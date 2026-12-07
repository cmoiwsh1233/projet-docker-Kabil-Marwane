# web : nginx sert les fichiers statiques et fait le reverse-proxy vers les API.
# L'image officielle nginx substitue les variables ${CATALOG_URL} / ${ORDERS_URL}
# dans les fichiers de /etc/nginx/templates/ au démarrage (envsubst automatique).
FROM nginx:1.27-alpine

# Les pages du site
COPY public/ /usr/share/nginx/html/

# Le modèle de conf : il devient /etc/nginx/conf.d/default.conf au boot, variables remplies
COPY default.conf.template /etc/nginx/templates/default.conf.template

EXPOSE 80
