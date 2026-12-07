# catalog-api : le catalogue des concerts (Python 3.12 / FastAPI).
# Même image réutilisée par le service catalog-seed (il lance seed.py au lieu d'uvicorn).
FROM python:3.12-slim

WORKDIR /app

# 1) Les dépendances d'abord : cette couche ne se reconstruit que si requirements.txt change.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 2) Le code ensuite : modifier app.py ne refait PAS le pip install (cache).
COPY . .

EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
