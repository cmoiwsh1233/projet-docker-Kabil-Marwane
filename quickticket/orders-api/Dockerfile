# orders-api : les commandes (Node.js 20 / Express).
FROM node:20-alpine

WORKDIR /app

# 1) Dépendances d'abord (couche en cache tant que package.json ne bouge pas).
COPY package.json ./
RUN npm install --omit=dev

# 2) Le code ensuite.
COPY . .

EXPOSE 3000

CMD ["npm", "start"]
