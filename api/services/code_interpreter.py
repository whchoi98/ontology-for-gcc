"""Sandbox for charts and clustering — not connected in this deployment.

The design runs this code in an AgentCore Code Interpreter microVM. Three things
that needs are absent here: an interpreter to call, a boto3 that knows the
`bedrock-agentcore` data plane (the image pins 1.36.0, which does not), and a
task-role grant for it. So `execute()` answers ``unavailable`` without calling
AWS, and its callers compute in the API container (scikit-learn, matplotlib
with NanumGothic).

Connecting it is one file: a session per call (StartCodeInterpreterSession,
InvokeCodeInterpreter, StopCodeInterpreterSession) behind the same return
shape, and `unavailable_reason()` returning None once it works.
"""
from __future__ import annotations

from typing import Optional

# The preamble a sandbox run needs for Korean labels. The local renderers set the
# same two rcParams themselves.
NANUM_PREAMBLE = """
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'NanumGothic'
plt.rcParams['axes.unicode_minus'] = False
"""


def unavailable_reason() -> Optional[str]:
    """Why the sandbox is not used, or None when it is. The ops page reads this
    to say where charts and clusters are computed."""
    return "not_connected"


def execute(
    code: str,
    files: Optional[list] = None,
    timeout_s: int = 60,
) -> dict:
    """Run a Python snippet in the sandbox.

    Returns ``{'output': str, 'images': list[bytes(PNG)], 'error': str}``, plus
    ``'unavailable': reason`` when the sandbox was not called — the caller then
    computes locally and has nothing to warn about.
    """
    reason = unavailable_reason()
    return {"output": "", "images": [], "error": f"sandbox unavailable: {reason}", "unavailable": reason}
