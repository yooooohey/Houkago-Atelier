FROM node:22-slim

WORKDIR /app

# Install dependencies (including devDependencies needed for vite build and tsx runtime)
COPY package.json ./
RUN npm install --legacy-peer-deps

# Copy application source and build frontend bundle
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["npx", "tsx", "server.ts"]
