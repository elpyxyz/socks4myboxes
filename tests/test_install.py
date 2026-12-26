import os
import pty
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).parent.parent


@unittest.skipUnless(shutil.which("git"), "needs git")
class InstallTests(unittest.TestCase):
    """install.sh up to run.sh, which is a stand-in here that stops it."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        programs = self.folder / "bin"
        programs.mkdir()
        docker = programs / "docker"
        docker.write_text("#!/bin/sh\n")
        docker.chmod(0o755)
        self.environment = {
            name: value
            for name, value in os.environ.items()
            if not name.startswith("CENTER_")
        } | {
            "PATH": f"{programs}:{os.environ['PATH']}",
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_SYSTEM": os.devnull,
            **{
                f"GIT_{role}_{key}": value
                for role in ("AUTHOR", "COMMITTER")
                for key, value in (("NAME", "Test"), ("EMAIL", "test@example.com"))
            },
        }

        self.origin = self.folder / "origin"
        (self.origin / "deploy").mkdir(parents=True)
        for name in ("install.sh", "common.sh"):
            shutil.copy(ROOT / "deploy" / name, self.origin / "deploy")
        shutil.copy(ROOT / ".env.example", self.origin)
        (self.origin / ".gitignore").write_text(".env\n")
        self.git("init", "-q", "-b", "main")
        self.release("old")
        self.checkout = self.folder / "checkout"
        self.git("clone", "-q", str(self.origin), str(self.checkout))
        self.env = self.checkout / ".env"

    def git(self, *arguments, folder=None):
        subprocess.run(
            ("git", *arguments),
            cwd=folder or self.origin,
            env=self.environment,
            check=True,
            capture_output=True,
        )

    def release(self, version):
        run = self.origin / "deploy" / "run.sh"
        run.write_text(f"#!/bin/sh\necho building {version}\nexit 3\n")
        run.chmod(0o755)
        self.git("add", ".")
        self.git("commit", "-q", "-m", version)

    def install(self, *options, **settings):
        result = subprocess.run(
            ("./deploy/install.sh", *options),
            cwd=self.checkout,
            env=self.environment | settings,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            timeout=30,
        )
        return result.returncode, result.stdout

    def test_goes_on_with_the_new_version_of_itself(self):
        script = self.origin / "deploy" / "install.sh"
        script.write_text(
            script.read_text().replace(
                "need_docker\n", 'echo "new script: $*"\nneed_docker\n', 1
            )
        )
        self.release("new")
        status, output = self.install()
        self.assertEqual(status, 3, output)
        self.assertIn("building new", output)
        self.assertIn("new script: --without-pull", output)

    def test_stops_when_it_cannot_update(self):
        run = self.checkout / "deploy" / "run.sh"
        run.write_text(run.read_text().replace("old", "mine"))
        self.release("new")
        for problem in ("the same file was changed", "no connection"):
            with self.subTest(problem):
                if problem == "no connection":
                    self.git("checkout", "-q", "--", ".", folder=self.checkout)
                    self.origin.rename(self.folder / "gone")
                before = run.read_text()
                status, output = self.install()
                self.assertEqual(status, 1, output)
                self.assertIn("could not update", output)
                self.assertNotIn("building", output)
                self.assertEqual(run.read_text(), before)
                self.assertFalse(self.env.exists())
        self.assertIn("building old", self.install("--without-pull")[1])

    def test_without_a_branch_or_git_it_installs_what_is_there(self):
        self.release("new")
        self.git("checkout", "-q", "--detach", folder=self.checkout)
        self.assertIn("building old", self.install()[1])
        shutil.rmtree(self.checkout / ".git")
        self.assertIn("building old", self.install()[1])

    def test_keeps_an_env_file_that_is_there(self):
        old = "# mine\nCENTER_HOST=control.example.com\nCOMPOSE_FILE=mine.yaml\n"
        self.env.write_text(old)
        self.assertEqual(self.install()[0], 3)
        self.assertEqual(self.env.read_text(), old)

    def test_forgets_the_old_name_of_the_compose_file(self):
        for end in ("\n", "\r\n"):
            with self.subTest(end):
                rest = "# mine\nCENTER_HOST=control.example.com\n"
                self.env.write_text(f"COMPOSE_FILE=compose.center.yaml{end}{rest}")
                self.assertEqual(self.install()[0], 3)
                self.assertEqual(self.env.read_text(), rest)

    def test_takes_settings_from_the_environment(self):
        status, output = self.install(CENTER_HOST="control.example.com", CENTER_PORT="")
        self.assertEqual(status, 3, output)
        lines = self.env.read_text().splitlines()
        self.assertIn("CENTER_HOST=control.example.com", lines)
        self.assertIn("CENTER_PORT=8090", lines)
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)
        self.install(CENTER_PORT="8091")
        lines = self.env.read_text().splitlines()
        self.assertIn("CENTER_HOST=control.example.com", lines)
        self.assertIn("CENTER_PORT=8091", lines)

    def test_checks_the_host(self):
        self.install()
        before = self.env.read_text()
        for bad in ("https://x.example", "x.example:7443", "x y", "a\nCENTER_PORT=1"):
            with self.subTest(bad):
                status, output = self.install(CENTER_HOST=bad)
                self.assertEqual(status, 1, output)
                self.assertIn("a name or an address only", output)
                self.assertNotIn("building", output)
                self.assertEqual(self.env.read_text(), before)
        for good in ("x.example", "192.0.2.1", "2001:db8::1"):
            with self.subTest(good):
                self.assertEqual(self.install(CENTER_HOST=good)[0], 3)
        for bad in ("localhost", "127.0.0.1", "::1"):
            with self.subTest(bad):
                status, output = self.install(CENTER_HOST=bad)
                self.assertEqual(status, 1, output)
                self.assertIn("172.17.0.1", output)
                self.assertNotIn("building", output)
        self.env.write_text("CENTER_HOST=https://x.example\n")
        self.assertEqual(self.install()[0], 1)

    def test_asks_again_for_a_host_that_no_box_can_use(self):
        ours, terminal = pty.openpty()
        self.addCleanup(os.close, ours)
        os.write(ours, b"https://x.example\n127.0.0.1\ncontrol.example.com\n")
        subprocess.run(
            ("./deploy/install.sh",),
            cwd=self.checkout,
            env=self.environment,
            stdin=terminal,
            stdout=terminal,
            stderr=terminal,
            timeout=30,
        )
        os.close(terminal)
        lines = self.env.read_text().splitlines()
        self.assertIn("CENTER_HOST=control.example.com", lines)

    def test_unknown_option(self):
        status, output = self.install("--without-help")
        self.assertEqual(status, 1)
        self.assertIn("--without-pull", output)


if __name__ == "__main__":
    unittest.main()
