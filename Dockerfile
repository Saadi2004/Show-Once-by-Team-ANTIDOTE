FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund --legacy-peer-deps

COPY . .
RUN npm run build \
  && mkdir -p /app/generated \
  && chmod -R a+rwX /app/generated

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
