import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

// ── CloudFront → ALB origin verify (2026-11-11 live hardening 을 IaC 로 backport) ──
// CloudFront origin 이 X-Origin-Verify 헤더를 보내고 ALB listener 는 이 헤더가 일치할
// 때만 forward 한다. 헤더가 없으면 default 403 → ALB DNS 직접 호출 차단 (SG prefix list 위
// 2 번째 방어선). 소스가 live 와 어긋나면 redeploy 시 CF 헤더가 빠져 outage 가 나거나
// listener 가 되돌려져 보안 회귀가 생긴다.
export const ORIGIN_VERIFY_HEADER = 'X-Origin-Verify';
export const DEFAULT_ORIGIN_VERIFY_SECRET_NAME = 'ontology-gcc/dev/cloudfront-origin-verify';

/**
 * 이 배포의 자원 이름 prefix. API 는 이 값(GCC_RESOURCE_PREFIX)에서 ECS 클러스터와 서비스,
 * Neptune 클러스터, 검색 컬렉션의 이름을 만든다 (api/services/infra_status.py).
 */
export const RESOURCE_PREFIX = 'ontology-gcc-dev';

/**
 * Origin verify 시크릿 값을 CloudFormation dynamic reference 로 반환한다.
 * 스택마다 *자기 리전* 에서 이름으로 따로 resolve 한다. cross-stack export 로 넘기지
 * 않으므로 값이 SSM 파라미터·Output 에 평문으로 남지 않는다.
 * 이름 우선순위: prop → `-c originVerifySecretName=` → 기본값.
 */
export function originVerifySecretValue(scope: Construct, secretName?: string): string {
  const name = secretName
    ?? (scope.node.tryGetContext('originVerifySecretName') as string | undefined)
    ?? DEFAULT_ORIGIN_VERIFY_SECRET_NAME;
  // Secret.fromSecretNameV2(...).secretValue 를 쓰지 않는다: partial ARN 으로 렌더링되는데,
  // 이름이 '-' + 6자 ("-verify") 로 끝나면 Secrets Manager 가 이를 랜덤 suffix 로 오인해 못 찾을
  // 수 있다 (Secrets Manager troubleshooting 문서 — 전체 ARN 또는 이름 사용 권장).
  // → {{resolve:secretsmanager:<name>:SecretString:::}} (이름 기반) 으로 렌더링.
  return cdk.SecretValue.secretsManager(name).unsafeUnwrap();
}

export interface ComputeStackProps extends cdk.StackProps {
  vpc: ec2.IVpc;
  albSg: ec2.SecurityGroup;
  appSg: ec2.SecurityGroup;
  neptuneEndpoint: string;
  openSearchEndpoint: string;
  rawDocsBucket: s3.IBucket;
  uploadsBucket: s3.IBucket;
  syntheticDataBucket: s3.IBucket;
  bedrockKbId: string;
  bedrockGuardrailId: string;
  agentCoreMemoryId: string;
  /** Origin verify 시크릿 이름 (ap-northeast-2). 미지정 시 context → 기본값. */
  originVerifySecretName?: string;
}

export class ComputeStack extends cdk.Stack {
  public readonly alb: elbv2.ApplicationLoadBalancer;
  /** API 태스크의 role. EdgeStack 이 CloudFront 와 Cognito 읽기 권한을 여기에 붙인다. */
  public readonly apiTaskRole: iam.IRole;
  public readonly originAuthSecretArn: string;
  public readonly apiServiceArn: string;
  public readonly webServiceArn: string;

  constructor(scope: Construct, id: string, props: ComputeStackProps) {
    super(scope, id, props);
    // -c stage=prod 면 DEMO_PUBLIC_MODE 생략 (ADR-0016 — Kiro fix).
    const stage = (this.node.tryGetContext('stage') ?? 'dev') as string;

    const cluster = new ecs.Cluster(this, 'Cluster', {
      vpc: props.vpc,
      clusterName: 'ontology-gcc-dev-cluster',
      containerInsights: true,
    });

    // ECR repos 는 옛 compute stack destroy 시 RETAIN 으로 살아남음.
    // 새 stack 이 *동일 이름 create* 시 충돌 → fromRepositoryName 으로 import.
    // 이미지 데이터 (latest + SHA tags) 모두 보존됨.
    const apiRepo = ecr.Repository.fromRepositoryName(this, 'ApiRepo', 'ontology-gcc-dev-api');
    const webRepo = ecr.Repository.fromRepositoryName(this, 'WebRepo', 'ontology-gcc-dev-web');

    const originAuthSecret = new secrets.Secret(this, 'OriginAuthSecret', {
      secretName: 'ontology-gcc-dev/origin-auth',
      generateSecretString: { passwordLength: 48, excludePunctuation: true },
    });
    this.originAuthSecretArn = originAuthSecret.secretArn;

    const taskRole = new iam.Role(this, 'TaskRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
    });
    this.apiTaskRole = taskRole;

    // ── IAM scope-down (ADR-0015 — Kiro high-severity fix) ──
    // 이전: NeptuneFullAccess managed policy + bedrock/aoss '*' → container 침해 시
    // account-wide blast radius. 사용 중인 model · collection · cluster 만 명시.
    const region = cdk.Stack.of(this).region;
    const account = cdk.Stack.of(this).account;

    taskRole.addToPolicy(new iam.PolicyStatement({
      actions: [
        'neptune-db:connect',
        'neptune-db:ReadDataViaQuery',
        'neptune-db:WriteDataViaQuery',
        'neptune-db:DeleteDataViaQuery',
        'neptune-db:GetEngineStatus',
        'neptune-db:GetQueryStatus',
      ],
      resources: [`arn:aws:neptune-db:${region}:${account}:*/*`],
    }));

    taskRole.addToPolicy(new iam.PolicyStatement({
      actions: [
        'bedrock:InvokeModel',
        'bedrock:InvokeModelWithResponseStream',
        'bedrock:Converse',
        'bedrock:ConverseStream',
        'bedrock:Retrieve',
      ],
      resources: [
        `arn:aws:bedrock:${region}:${account}:inference-profile/global.*`,
        `arn:aws:bedrock:*:${account}:inference-profile/global.*`,
        `arn:aws:bedrock:*::foundation-model/anthropic.claude-*`,
        `arn:aws:bedrock:*::foundation-model/cohere.embed-*`,
        `arn:aws:bedrock:*::foundation-model/cohere.rerank-*`,
      ],
    }));

    taskRole.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock:ApplyGuardrail'],
      resources: [`arn:aws:bedrock:${region}:${account}:guardrail/*`],
    }));

    taskRole.addToPolicy(new iam.PolicyStatement({
      actions: ['aoss:APIAccessAll'],
      resources: [`arn:aws:aoss:${region}:${account}:collection/*`],
    }));

    // ── 운영 화면의 상태 읽기 (GET /api/ops/resources, api/services/infra_status.py) ──
    // 이 배포의 자원만 describe 한다. CloudFront 와 Cognito 읽기 권한은 그 자원을 만드는
    // EdgeStack 이 준다. 서비스 ARN 은 서비스 construct 에서 가져오지 않고 직접 적는다:
    // 참조하면 role 의 policy 가 그 role 을 쓰는 서비스에 의존한다. @see ADR-0025
    taskRole.addToPolicy(new iam.PolicyStatement({
      sid: 'InfraStatusEcsServices',
      actions: ['ecs:DescribeServices'],
      resources: ['api', 'web'].map((svc) =>
        `arn:aws:ecs:${region}:${account}:service/${RESOURCE_PREFIX}-cluster/${RESOURCE_PREFIX}-${svc}`),
    }));
    // Neptune 의 관리 API 는 RDS 의 것이다. 클러스터와 인스턴스의 식별자는 DataStack 이 정한다.
    taskRole.addToPolicy(new iam.PolicyStatement({
      sid: 'InfraStatusNeptune',
      actions: ['rds:DescribeDBClusters', 'rds:DescribeDBInstances'],
      resources: [
        `arn:aws:rds:${region}:${account}:cluster:${RESOURCE_PREFIX}-neptune`,
        `arn:aws:rds:${region}:${account}:db:${RESOURCE_PREFIX}-neptune-*`,
      ],
    }));
    // BatchGetCollection 은 resource type 이 없다. 컬렉션 이름이 condition key 다.
    taskRole.addToPolicy(new iam.PolicyStatement({
      sid: 'InfraStatusSearchCollection',
      actions: ['aoss:BatchGetCollection'],
      resources: ['*'],
      conditions: { StringEquals: { 'aoss:collection': RESOURCE_PREFIX } },
    }));
    // GetMetricData 는 resource-level permission 이 없어 계정의 모든 metric 을 읽는 권한이다.
    // 화면이 묻는 것은 Neptune 인스턴스의 메모리와 CPU, 버킷 세 개의 크기와 객체 수다.
    taskRole.addToPolicy(new iam.PolicyStatement({
      sid: 'InfraStatusMetrics',
      actions: ['cloudwatch:GetMetricData'],
      resources: ['*'],
    }));

    props.rawDocsBucket.grantReadWrite(taskRole);
    props.uploadsBucket.grantReadWrite(taskRole);
    props.syntheticDataBucket.grantReadWrite(taskRole);
    originAuthSecret.grantRead(taskRole);

    // 로그인 설정은 synth 시점의 환경에서 읽는다. EdgeStack 이 Lambda@Edge 에 설정하는 값과
    // 같은 출처다 (ADR-0017). 값이 없으면 변수를 만들지 않는다: API 는 로그인 설정이 없다고
    // 답하고(503) 화면은 로그인 버튼을 내지 않는다.
    const cognitoEnv: Record<string, string> = {};
    for (const key of ['COGNITO_USER_POOL_ID', 'COGNITO_CLIENT_ID', 'COGNITO_DOMAIN']) {
      const value = process.env[key];
      if (value) cognitoEnv[key] = value;
    }

    // ── API task ──
    const apiTask = new ecs.FargateTaskDefinition(this, 'ApiTask', {
      cpu: 1024, memoryLimitMiB: 2048,
      runtimePlatform: {
        cpuArchitecture: ecs.CpuArchitecture.ARM64,
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
      },
      taskRole,
    });
    apiTask.addContainer('api', {
      image: ecs.ContainerImage.fromEcrRepository(apiRepo, 'latest'),
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'api',
        logRetention: logs.RetentionDays.ONE_MONTH,
      }),
      portMappings: [{ containerPort: 8000 }],
      environment: {
        AWS_REGION: cdk.Stack.of(this).region,
        NEPTUNE_ENDPOINT: props.neptuneEndpoint,
        OPENSEARCH_ENDPOINT: props.openSearchEndpoint,
        OPENSEARCH_INDEX: 'ontology-gcc-dev-kb-index',
        // Sonnet 5.5 는 sampling 파라미터를 받지 않고 effort 로 깊이를 조절한다. @see ADR-0023
        BEDROCK_CHAT_MODEL_ID: 'global.anthropic.claude-sonnet-5-5',
        GCC_SONNET_EFFORT: 'low',
        BEDROCK_EMBED_MODEL_ID: 'global.cohere.embed-v4:0',
        BEDROCK_KB_ID: props.bedrockKbId,
        BEDROCK_GUARDRAIL_ID: props.bedrockGuardrailId,
        AGENTCORE_MEMORY_ID: props.agentCoreMemoryId,
        RAW_DOCS_BUCKET: props.rawDocsBucket.bucketName,
        UPLOADS_BUCKET: props.uploadsBucket.bucketName,
        SYNTHETIC_DATA_BUCKET: props.syntheticDataBucket.bucketName,
        ONTOLOGY_ENV: stage,
        GCC_RESOURCE_PREFIX: RESOURCE_PREFIX,
        ...cognitoEnv,
        // DEMO_PUBLIC_MODE 가 production 으로 누수되면 모든 API 무인증 노출.
        // stage=prod 일 때 *환경변수 자체 생성 안 함* → fail-closed. ADR-0016.
        ...(stage === 'prod' ? {} : { DEMO_PUBLIC_MODE: 'true' }),
      },
      secrets: { ORIGIN_AUTH_TOKEN: ecs.Secret.fromSecretsManager(originAuthSecret) },
    });

    // ── Web task ──
    const webTask = new ecs.FargateTaskDefinition(this, 'WebTask', {
      cpu: 512, memoryLimitMiB: 1024,
      runtimePlatform: {
        cpuArchitecture: ecs.CpuArchitecture.ARM64,
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
      },
    });
    webTask.addContainer('web', {
      image: ecs.ContainerImage.fromEcrRepository(webRepo, 'latest'),
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'web',
        logRetention: logs.RetentionDays.ONE_MONTH,
      }),
      portMappings: [{ containerPort: 3000 }],
      environment: {
        NEXT_PUBLIC_API_BASE: '/api',
      },
    });

    const apiService = new ecs.FargateService(this, 'ApiService', {
      cluster,
      serviceName: 'ontology-gcc-dev-api',
      taskDefinition: apiTask,
      desiredCount: 2,
      securityGroups: [props.appSg],
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      assignPublicIp: false,
    });
    const webService = new ecs.FargateService(this, 'WebService', {
      cluster,
      serviceName: 'ontology-gcc-dev-web',
      taskDefinition: webTask,
      desiredCount: 2,
      securityGroups: [props.appSg],
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      assignPublicIp: false,
    });

    // health check 를 통과하지 못하는 배포는 stack update 를 붙잡지 않고 이전 배포로 되돌린다.
    // L1 에 직접 설정한다: L2 의 `circuitBreaker` prop 은 DeploymentController {Type: ECS} 도
    // 함께 설정하고, CloudFormation 은 그 변경을 이름이 고정된 이 서비스들의 교체로 처리한다.
    for (const service of [apiService, webService]) {
      (service.node.defaultChild as ecs.CfnService).addPropertyOverride(
        'DeploymentConfiguration.DeploymentCircuitBreaker', { Enable: true, Rollback: true });
    }

    // ── Public ALB (Prefix List SG 로 CloudFront 만 ingress) ──
    this.alb = new elbv2.ApplicationLoadBalancer(this, 'Alb', {
      vpc: props.vpc,
      internetFacing: true,
      securityGroup: props.albSg,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
    });
    // X-Origin-Verify 가 없거나 틀리면 default action 이 403 을 돌려준다 (상단 ORIGIN_VERIFY_HEADER 주석).
    // construct ID ('Http', 'ApiTargets', 'WebTargets') 는 유지 → Listener·TargetGroup logical ID 불변.
    const listener = this.alb.addListener('Http', {
      port: 80,
      open: false,
      defaultAction: elbv2.ListenerAction.fixedResponse(403, { contentType: 'text/plain', messageBody: 'Forbidden' }),
    });
    const fromCloudFront = elbv2.ListenerCondition.httpHeader(
      ORIGIN_VERIFY_HEADER,
      [originVerifySecretValue(this, props.originVerifySecretName)],
    );

    listener.addTargets('ApiTargets', {
      port: 8000,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [apiService],
      healthCheck: { path: '/healthz', healthyHttpCodes: '200' },
      conditions: [elbv2.ListenerCondition.pathPatterns(['/api/*', '/healthz']), fromCloudFront],
      priority: 10,
    });
    // Web 은 default forward 대신 priority 100 rule. 50000 은 live 의 out-of-band rule 이
    // 쓰고 있어 PriorityInUse 가 나므로 피한다 (배포 후 50000 rule 은 중복이라 수동 삭제 가능).
    listener.addTargets('WebTargets', {
      port: 3000,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [webService],
      healthCheck: { path: '/', healthyHttpCodes: '200,307' },
      conditions: [fromCloudFront],
      priority: 100,
    });

    this.apiServiceArn = apiService.serviceArn;
    this.webServiceArn = webService.serviceArn;

    new cdk.CfnOutput(this, 'AlbDnsName', { value: this.alb.loadBalancerDnsName });
  }
}
