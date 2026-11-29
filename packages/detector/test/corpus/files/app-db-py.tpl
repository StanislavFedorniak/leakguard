import os
from sqlalchemy import create_engine

DATABASE_URL = "postgresql://app:<<secret:password:high>>@db.internal:5432/app"
REPLICA_URL = os.environ["REPLICA_URL"]

engine = create_engine(DATABASE_URL, pool_size=5)
replica = create_engine(REPLICA_URL)
