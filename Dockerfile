# Playwright's image ships Chromium and its system libraries.
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm prune --omit=dev

# Use the image's bundled Chromium.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
EXPOSE 3000
CMD ["npm", "start"]
