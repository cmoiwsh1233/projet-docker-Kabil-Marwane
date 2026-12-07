# worker : fabrique les billets (Python 3.12). N'écoute sur aucun port.
FROM python:3.12-slim

WORKDIR /app

# 1) Dépendances d'abord (cache).
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 2) Le code ensuite.
COPY . .

CMD ["python", "worker.py"]
