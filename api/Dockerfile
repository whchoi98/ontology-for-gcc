FROM --platform=linux/arm64 public.ecr.aws/docker/library/python:3.12-slim
WORKDIR /app
# fonts-nanum: matplotlib NanumGothic 한글 폰트 (시나리오 C 인사이트 차트).
RUN apt-get update && apt-get install -y --no-install-recommends \
      gcc curl fonts-nanum fontconfig \
    && fc-cache -f \
    && rm -rf /var/lib/apt/lists/*
COPY api/requirements.txt /app/api/requirements.txt
RUN pip install --no-cache-dir -r /app/api/requirements.txt
COPY api /app/api
COPY data /app/data
COPY ontology /app/ontology
# The server and the one-off loader tasks run as an unprivileged user (ADR-0025).
# Nothing under /app is written at run time: the bytecode is compiled here, and
# matplotlib and fontconfig keep their caches under /tmp (the user has no home).
RUN python -m compileall -q /app/api /app/data \
    && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin app
ENV PYTHONPATH=/app \
    HOME=/tmp \
    MPLCONFIGDIR=/tmp/matplotlib \
    XDG_CACHE_HOME=/tmp/.cache
USER app
# Build matplotlib's font list once, so the first chart does not pay for it.
RUN python -c "import matplotlib; matplotlib.use('Agg'); import matplotlib.font_manager"
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fs http://localhost:8000/healthz || exit 1
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
