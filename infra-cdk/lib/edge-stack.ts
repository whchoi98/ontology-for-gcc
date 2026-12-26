import * as cdk from 'aws-cdk-lib';
import * as cf from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { Construct } from 'constructs';
import { ORIGIN_VERIFY_HEADER, RESOURCE_PREFIX, originVerifySecretValue } from './compute-stack';

export interface EdgeStackProps extends cdk.StackProps {
  alb: elbv2.IApplicationLoadBalancer;
  /** API 태스크의 role (ComputeStack). 이 스택의 배포와 사용자 풀을 읽는 권한을 붙인다. */
  apiTaskRole: iam.IRole;
  domainName?: string;  // optional — first deploy without
  /** Origin verify 시크릿 이름. 이 스택 리전 (us-east-1) 에서 resolve. 미지정 시 context → 기본값. */
  originVerifySecretName?: string;
}

export class EdgeStack extends cdk.Stack {
  public readonly distribution: cf.Distribution;
  public readonly userPool: cognito.UserPool;

  constructor(scope: Construct, id: string, props: EdgeStackProps) {
    super(scope, id, props);

    // ── ACM ────────────────────────────────────────────────────────
    // Wildcard *.whchoi.net cert 가 이미 발급 (ISSUED) — DNS validation 우회.
    // *.whchoi.net 이 gcc.whchoi.net 을 cover. 별도 cert 발급 불필요.
    let cert: acm.ICertificate | undefined;
    if (props.domainName) {
      cert = acm.Certificate.fromCertificateArn(
        this,
        'Cert',
        `arn:aws:acm:us-east-1:${this.account}:certificate/7d53182a-2a2a-4225-a319-4f94030561b7`,
      );
    }

    // ── Lambda@Edge auth function (Plan 5 Task 5.5.1) ─────────────
    // RS256 Cognito JWT verification with JWKS TTL caching.
    // ADR-0018 — Lambda@Edge env var 미지원 우회: synth time 에 .env 의
    // COGNITO_USER_POOL_ID 값을 source 에 string replace 후 임시 디렉토리에
    // write → fromAsset 으로 deploy. 첫 deploy 는 ID empty (DEMO 모드 의존),
    // user pool 생성 후 .env 채우고 재배포 시 정상 인증.
    const userPoolId = process.env.COGNITO_USER_POOL_ID || '';
    // 사용자 풀 ID 는 `<region>_<id>` 다. JWKS 주소의 region 은 풀이 있는 region 이어야 하므로
    // ID 에서 읽는다. ID 가 없으면 함수가 검증하지 않으므로 이 값은 쓰이지 않는다.
    const cognitoRegion = userPoolId.includes('_')
      ? userPoolId.split('_')[0]
      : (process.env.AWS_REGION || 'ap-northeast-2');

    const lambdaSrc = fs.readFileSync(
      path.join(__dirname, '..', 'lambda-edge-auth', 'index.js'),
      'utf-8',
    )
      .replace(
        "const USER_POOL_ID = process.env.USER_POOL_ID || '';",
        `const USER_POOL_ID = ${JSON.stringify(userPoolId)};`,
      )
      .replace(
        "const COGNITO_REGION = process.env.COGNITO_REGION || 'ap-northeast-2';",
        `const COGNITO_REGION = ${JSON.stringify(cognitoRegion)};`,
      );

    const lambdaTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcc-edge-auth-'));
    fs.writeFileSync(path.join(lambdaTmpDir, 'index.js'), lambdaSrc);

    const authFn = new cf.experimental.EdgeFunction(this, 'AuthEdge', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(lambdaTmpDir),
    });

    // ── CloudFront ────────────────────────────────────────────────
    // CF → Public ALB (with Prefix List SG): ALB 는 internetFacing 이지만 SG
    // 에서 CloudFront managed prefix list 만 ingress 허용 → 외부 직접 접근 불가.
    // 추가로 모든 origin request 에 X-Origin-Verify 헤더를 첨부하고, ALB listener 가
    // 이 헤더가 일치할 때만 forward (아니면 403). 헤더를 빼면 ALB 가 전부 403 → outage.
    // dynamic reference 는 *이 스택 리전 (us-east-1)* 에서 이름으로 resolve 되므로
    // us-east-1 에 같은 이름의 시크릿 (ap-northeast-2 원본의 replica) 이 있어야 한다.
    this.distribution = new cf.Distribution(this, 'Dist', {
      defaultBehavior: {
        origin: new origins.LoadBalancerV2Origin(props.alb, {
          protocolPolicy: cf.OriginProtocolPolicy.HTTP_ONLY,
          httpPort: 80,
          customHeaders: {
            [ORIGIN_VERIFY_HEADER]: originVerifySecretValue(this, props.originVerifySecretName),
          },
        }),
        viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        // POST/PUT/DELETE/OPTIONS/PATCH 허용 — 14 시나리오 API가 POST 사용.
        // 브라우저가 호출하는 fetch가 CloudFront 403을 받지 않도록 명시.
        allowedMethods: cf.AllowedMethods.ALLOW_ALL,
        cachePolicy: cf.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cf.OriginRequestPolicy.ALL_VIEWER,
        edgeLambdas: [
          {
            functionVersion: authFn.currentVersion,
            eventType: cf.LambdaEdgeEventType.VIEWER_REQUEST,
          },
        ],
      },
      domainNames: props.domainName ? [props.domainName] : undefined,
      certificate: cert,
      priceClass: cf.PriceClass.PRICE_CLASS_200,
    });

    // ── Cognito ───────────────────────────────────────────────────
    const cfDomain = `https://${this.distribution.distributionDomainName}`;
    const customDomain = props.domainName ? `https://${props.domainName}` : undefined;

    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'ontology-gcc-dev-userpool',
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      passwordPolicy: { minLength: 8, requireDigits: true, requireLowercase: true, requireUppercase: true, requireSymbols: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    new cognito.UserPoolClient(this, 'UserPoolClient', {
      userPool: this.userPool,
      generateSecret: true,
      authFlows: { userPassword: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        // API 의 route 와 글자 그대로 같아야 한다 (api/routers/auth.py): ALB 는 `/api/*` 만
        // api 서비스로 보내므로 콜백은 `/api/auth/callback` 이고, 로그아웃 뒤 돌아갈 주소는
        // `/` 로 끝난다.
        callbackUrls: [
          `${cfDomain}/api/auth/callback`,
          ...(customDomain ? [`${customDomain}/api/auth/callback`] : []),
        ],
        logoutUrls: [
          `${cfDomain}/`,
          ...(customDomain ? [`${customDomain}/`] : []),
        ],
        scopes: [cognito.OAuthScope.EMAIL, cognito.OAuthScope.OPENID],
      },
    });

    // ── 운영 화면의 상태 읽기 (GET /api/ops/resources) ────────────────
    // API 가 이 배포와 이 사용자 풀을 읽는다. 권한은 자원 옆인 여기서 준다: role 은
    // ComputeStack 의 것이지만 그 스택은 다른 region 에서 먼저 만들어져 이 자원들의 ARN 을
    // 알 수 없다. 배포 ID 는 parameter 로 남기고 API 가 그 값을 읽는다. @see ADR-0025
    const distributionIdParam = new ssm.StringParameter(this, 'DistributionIdParam', {
      parameterName: `/${RESOURCE_PREFIX}/edge/distribution-id`,
      stringValue: this.distribution.distributionId,
      description: 'CloudFront distribution id, read by the API infra status page',
    });
    new iam.Policy(this, 'ApiInfraStatusPolicy', {
      roles: [iam.Role.fromRoleName(this, 'ApiTaskRole', props.apiTaskRole.roleName)],
      statements: [
        // 이 배포 하나의 GetDistribution 만 준다. ListDistributions 는 계정의 모든 배포를
        // origin header 와 함께 돌려주므로 다른 프로젝트의 X-Origin-Verify 값이 따라온다.
        new iam.PolicyStatement({
          actions: ['cloudfront:GetDistribution'],
          resources: [this.distribution.distributionArn],
        }),
        new iam.PolicyStatement({
          actions: ['cognito-idp:DescribeUserPool'],
          resources: [this.userPool.userPoolArn],
        }),
        new iam.PolicyStatement({
          actions: ['ssm:GetParameter'],
          resources: [distributionIdParam.parameterArn],
        }),
      ],
    });

    new cdk.CfnOutput(this, 'CloudFrontDomainName', { value: this.distribution.distributionDomainName });
    new cdk.CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
  }
}
