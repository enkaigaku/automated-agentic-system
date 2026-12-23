FROM node:24.22.3-bookworm
ARG DEV_UID=1000
RUN apt-get update && apt-get install -y --no-install-recommends bubblewrap jq \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm@11.25.0 \
    && if [ "$DEV_UID" != 1000 ]; then usermod -u "$DEV_UID" node; fi
WORKDIR /workspaces/research-os
RUN mkdir -p node_modules apps/web/node_modules packages/agent-runtime/node_modules packages/database/node_modules packages/planning/node_modules packages/projects/node_modules \
    && chown -R node:node /workspaces /home/node
USER node
CMD ["sleep", "infinity"]
