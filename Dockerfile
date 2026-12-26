FROM python:3.13.18-slim-trixie@sha256:608ead88b4be5e5f73e861b3fc7cc07076c9565a907051140a252e4d7be36534
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONUTF8=1 HOME=/tmp
WORKDIR /app
COPY linux.lock .
RUN python -m pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: --require-hashes -r linux.lock && python -m pip check
COPY server.py prepare_movies.py deployment.py titles.json requirements.txt ./
COPY pal3/ ./pal3/
COPY frontend/ ./frontend/
USER 1000:1000
CMD ["python", "server.py"]
