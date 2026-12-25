FROM python:3.14-alpine
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY center ./center
# The volumes mounted here take over these owners when they are first created.
RUN adduser -D -H -u 10001 center \
    && install -d -o center -m 700 /data \
    && install -d -o center -m 755 /run/center
USER center
ENTRYPOINT ["python", "-m", "center"]
