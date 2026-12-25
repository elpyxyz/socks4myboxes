"""Tests the codes from a phone, and the QR code that sets them up."""

import base64
import hashlib
import unittest

from center import qr, second_factor

SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
# Read back with another program (ZXing) when this was written.
PICTURE = "d9596f60a2fe66efc8e855b2d6a23f23697f9cdbed96608721b6a9db7b1b47e0"


class SecondFactorTest(unittest.TestCase):
    def test_codes_are_those_of_the_standard(self):
        # From RFC 6238, appendix B, of which apps show the last 6 digits.
        secret = base64.b32encode(b"12345678901234567890").decode()
        for seconds, code in (
            (59, "287082"),
            (1111111109, "081804"),
            (1234567890, "005924"),
            (20000000000, "353130"),
        ):
            self.assertEqual(second_factor.code_at(secret, seconds // 30), code)

    def test_only_codes_from_about_now_are_right(self):
        now = 3000  # step 100
        for step, found in (98, None), (99, 99), (100, 100), (101, 101), (102, None):
            code = second_factor.code_at(SECRET, step)
            self.assertEqual(second_factor.find(SECRET, code, now, 0), found)
        code = second_factor.code_at(SECRET, 100)
        self.assertEqual(
            second_factor.find(SECRET, f"{code[:3]} {code[3:]}", now, 0), 100
        )
        self.assertIsNone(second_factor.find(SECRET, code, now, 100))
        for nonsense in ("", "12345", "٣٣٣٣٣٣", "x" * 1000):
            self.assertIsNone(second_factor.find(SECRET, nonsense, now, 0))

    def test_every_secret_is_new_and_fits_in_the_picture(self):
        secret = second_factor.new_secret()
        self.assertEqual(len(base64.b32decode(secret)), 20)
        self.assertNotEqual(secret, second_factor.new_secret())
        self.assertEqual(len(qr.squares(second_factor.link(secret))), qr.SIZE)

    def test_the_picture_is_one_that_was_read_back(self):
        rows = "\n".join(qr.squares(second_factor.link(SECRET)))
        self.assertEqual(hashlib.sha256(rows.encode()).hexdigest(), PICTURE)
        with self.assertRaises(ValueError):
            qr.squares("x" * 107)
