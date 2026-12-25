# Only for Docker Compose on a developer's machine. In Azure the function runs from a package, without an image.
# The base image exists only for x86-64; Docker Desktop emulates it on Apple silicon.
FROM --platform=linux/amd64 mcr.microsoft.com/azure-functions/node:4-node24

ENV AzureWebJobsScriptRoot=/home/site/wwwroot \
    AzureFunctionsJobHost__Logging__Console__IsEnabled=true

WORKDIR /home/site/wwwroot
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY host.json ./
COPY dist ./dist
