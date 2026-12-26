# Not Alpine, because this one has openssl already. It makes the certificates.
# The code comes last in each part, so that a change to it does not install anything again.
FROM python:3.14-slim AS base
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
# The volumes mounted here take over these owners when they are first created. Three users
# write into /network, and none can replace a file of another's.
RUN useradd --no-create-home --uid 10001 center \
    && install -d -o center -m 700 /data /authority \
    && install -d -o center -m 755 /run/center \
    && install -d -o center -m 700 /run/records /run/authority \
    && install -d -m 700 /tunnel \
    && install -d -m 1777 /network
ENTRYPOINT ["python", "-m", "center"]

FROM base AS api
COPY center ./center
# With a strict umask, only the owner may read the files of the checkout.
RUN chmod -R a+rX center
USER center

FROM base AS tunnel
RUN apt-get update \
    && apt-get install -y --no-install-recommends iproute2 nftables wireguard-tools \
    && rm -rf /var/lib/apt/lists/*
COPY center ./center
# As root, but without any right except to change the network of its container.

FROM base AS ssh
# Installing it makes keys, which would be the same for everyone who has this image.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssh-server \
    && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* \
    && useradd --no-create-home --uid 10002 --shell /usr/sbin/nologin boxes \
    && install -d -o boxes -m 700 /ssh
COPY center ./center
RUN chmod -R a+rX center
# sshd without root can log in nobody but its own user.
USER boxes
