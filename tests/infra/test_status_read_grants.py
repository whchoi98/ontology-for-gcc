"""The CDK source against the API code that depends on what it deploys.

The ops status page reads AWS with the API task role. Each read needs a grant,
each name the API derives from the resource prefix has to be the name a stack
gives the resource, and the login callback Cognito accepts has to be the route
the API serves. Nothing at synth time ties the TypeScript to the Python, so
this test reads the stack sources as text and compares. When it fails, fix the
side that drifted — see ADR-0025.
"""
from __future__ import annotations

import re
from pathlib import Path

from api.config import settings
from api.main import app

ROOT = Path(__file__).resolve().parents[2]
CDK_LIB = ROOT / 'infra-cdk' / 'lib'
STATUS_PY = ROOT / 'api' / 'services' / 'infra_status.py'

# boto3 call of the status page → the IAM action that allows it.
ACTION_OF = {
    ('ecs', 'describe_services'): 'ecs:DescribeServices',
    ('rds', 'describe_db_clusters'): 'rds:DescribeDBClusters',
    ('rds', 'describe_db_instances'): 'rds:DescribeDBInstances',
    ('opensearch_serverless', 'batch_get_collection'): 'aoss:BatchGetCollection',
    ('cloudwatch', 'get_metric_data'): 'cloudwatch:GetMetricData',
    ('cloudfront', 'get_distribution'): 'cloudfront:GetDistribution',
    ('cognito_idp', 'describe_user_pool'): 'cognito-idp:DescribeUserPool',
    ('ssm_edge', 'get_parameter'): 'ssm:GetParameter',
}


def _stack(name: str) -> str:
    return (CDK_LIB / name).read_text(encoding='utf-8')


def _status_calls() -> set:
    src = STATUS_PY.read_text(encoding='utf-8')
    return set(re.findall(r'aws_clients\.([a-z_]+)\(\)\.([a-z_]+)\(', src))


def test_every_status_read_has_a_grant():
    calls = _status_calls()
    assert calls, 'no AWS call found in infra_status.py'
    unknown = calls - set(ACTION_OF)
    assert not unknown, f'new status reads without an IAM action in this test: {sorted(unknown)}'
    granted = _stack('compute-stack.ts') + _stack('edge-stack.ts')
    missing = sorted(ACTION_OF[c] for c in calls if f"'{ACTION_OF[c]}'" not in granted)
    assert not missing, f'status reads the task role is not granted: {missing}'


def test_no_grant_outlives_its_read():
    """A status grant whose read was removed is a permission nobody uses."""
    compute = _stack('compute-stack.ts')
    edge = _stack('edge-stack.ts')
    status_block = compute[compute.index('InfraStatusEcsServices'):compute.index('grantReadWrite')]
    policy_block = edge[edge.index("'ApiInfraStatusPolicy'"):]
    # An action starts with a capital after the colon; a condition key (`aoss:collection`) does not.
    granted = set(re.findall(r"'([a-z-]+:[A-Z][A-Za-z]+)'", status_block + policy_block))
    used = {ACTION_OF[c] for c in _status_calls()}
    assert granted == used, f'granted but not read: {sorted(granted - used)}; read but not granted: {sorted(used - granted)}'


def test_distributions_are_never_listed():
    """ListDistributions returns every distribution of the account with its
    origin headers, other projects' X-Origin-Verify values included."""
    for name in ('compute-stack.ts', 'edge-stack.ts'):
        assert "'cloudfront:ListDistributions'" not in _stack(name)
    assert 'list_distributions(' not in STATUS_PY.read_text(encoding='utf-8')


def test_resource_prefix_is_one_value():
    compute = _stack('compute-stack.ts')
    m = re.search(r"export const RESOURCE_PREFIX = '([^']+)';", compute)
    assert m, 'RESOURCE_PREFIX not found in compute-stack.ts'
    prefix = m.group(1)
    # The API's default is the deployed value, so a task without the variable
    # still asks for the right names.
    assert settings.resource_prefix == prefix
    assert 'GCC_RESOURCE_PREFIX: RESOURCE_PREFIX' in compute
    # The names the API derives from the prefix are the names the stacks give.
    assert f"clusterName: '{prefix}-cluster'" in compute
    for service in ('api', 'web'):
        assert f"serviceName: '{prefix}-{service}'" in compute
    data = _stack('data-stack.ts')
    assert f"dbClusterIdentifier: '{prefix}-neptune'" in data
    assert re.search(r"dbInstanceIdentifier: '" + re.escape(prefix) + r"-neptune-[^']+'", data)
    assert f"name: '{prefix}'" in data  # the search collection


def test_distribution_id_parameter_is_the_one_the_api_reads():
    edge = _stack('edge-stack.ts')
    assert 'parameterName: `/${RESOURCE_PREFIX}/edge/distribution-id`' in edge
    status = STATUS_PY.read_text(encoding='utf-8')
    assert 'f"/{settings.resource_prefix}/edge/distribution-id"' in status


def test_cognito_callback_is_a_route_of_the_api():
    edge = _stack('edge-stack.ts')
    paths = set(re.findall(r'`\$\{(?:cfDomain|customDomain)\}(/[^`]*)`', edge))
    callbacks = {p for p in paths if p.endswith('/callback')}
    assert callbacks == {'/api/auth/callback'}, callbacks
    routes = {getattr(r, 'path', '') for r in app.routes}
    assert callbacks <= routes
    # The logout redirect is sent with a trailing slash (api/routers/auth.py),
    # and Cognito compares it as a string.
    assert '`${cfDomain}/`' in edge and '`${customDomain}/`' in edge


def test_services_roll_back_a_failed_deployment():
    compute = _stack('compute-stack.ts')
    assert "'DeploymentConfiguration.DeploymentCircuitBreaker', { Enable: true, Rollback: true }" in compute
    # The L2 prop would also set a deployment controller, which replaces the
    # fixed-name services.
    assert 'circuitBreaker:' not in compute
