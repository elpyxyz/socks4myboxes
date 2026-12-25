# Not Alpine, because this one has openssl already. It makes the certificates.
FROM python:3.14-slim AS center
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY center ./center
# The volumes mounted here take over these owners when they are first created. Two users
# write into /network, and neither can replace a file of the other's.
RUN useradd --no-create-home --uid 10001 center \
    && install -d -o center -m 700 /data /authority \
    && install -d -o center -m 755 /run/center \
    && install -d -m 700 /tunnel \
    && install -d -m 1777 /network
USER center
ENTRYPOINT ["python", "-m", "center"]

FROM center AS tunnel
# Root, but without any right except to change the network of its container.
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends iproute2 nftables wireguard-tools \
    && rm -rf /var/lib/apt/lists/*
