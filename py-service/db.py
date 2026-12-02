from pymongo import MongoClient
from dotenv import load_dotenv
import os

load_dotenv()

client = MongoClient(
    os.getenv("MONGO_URI"),
    serverSelectionTimeoutMS=2000,
    connectTimeoutMS=2000,
)
db = client["futureskills_ai"]