# Not Alpine, because this one has openssl already. It makes the certificates.
FROM python:3.14-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY center ./center
# The volumes mounted here take over these owners when they are first created.
RUN useradd --no-create-home --uid 10001 center \
    && install -d -o center -m 700 /data /authority \
    && install -d -o center -m 755 /run/center
USER center
ENTRYPOINT ["python", "-m", "center"]
