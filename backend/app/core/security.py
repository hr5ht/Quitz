import hashlib
import hmac
import os

from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

from .config import FERNET, SECRET_KEY


def enc(v):
    return FERNET.encrypt(v.encode()).decode() if v else None


def dec(v):
    return FERNET.decrypt(v.encode()).decode() if v else None


def scrypt(pw, salt):
    return Scrypt(salt=salt, length=32, n=2**14, r=8, p=1).derive(pw.encode()).hex()


def hash_password(pw):
    salt = os.urandom(16)
    return salt.hex() + "$" + scrypt(pw, salt)


def check_password(pw, stored):
    salt, h = stored.split("$")
    return hmac.compare_digest(scrypt(pw, bytes.fromhex(salt)), h)


def admin_token(split_id, pw_hash):
    # Stateless session for the admin, or for any member of a protected split (their own password hash).
    # Tied to the hash, so a new password logs the old sessions out.
    return hmac.new(SECRET_KEY, f"{split_id}:{pw_hash}".encode(), hashlib.sha256).hexdigest()
