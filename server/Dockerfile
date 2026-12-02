FROM node:20-slim

# zeus and @babel/core must be global installs — a local install breaks
# zeus's module aliasing (see README.md).
RUN npm install -g @zeppos/zeus-cli @babel/core

# Garmin Connect IQ: Java + the public Linux SDK (monkeyc). Device files are
# not public — the server clones them at startup from a private repo
# (GARMIN_DEVICES_TOKEN, see README.md).
ARG CIQ_SDK=connectiq-sdk-lin-9.3.0-2026-10-20-95888f262
RUN mkdir -p /usr/share/man/man1 \
  && apt-get update \
  && apt-get install -y --no-install-recommends openjdk-17-jre-headless unzip git curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL -o /tmp/sdk.zip "https://developer.garmin.com/downloads/connect-iq/sdks/${CIQ_SDK}.zip" \
  && unzip -q /tmp/sdk.zip -d /opt/ciq-sdk \
  && rm /tmp/sdk.zip \
  && chmod +x /opt/ciq-sdk/bin/*
ENV CIQ_SDK_HOME=/opt/ciq-sdk

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .

EXPOSE 8787
CMD ["npm", "start"]
