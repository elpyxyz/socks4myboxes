import os
import pty
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).parent.parent
RENAMED = {
    "CENTER_HOST": "CONTROL_CENTER_HOST",
    "CENTER_BOXES_BIND": "BOXES_BIND",
    "CENTER_SSH_PORT": "BOXES_SSH_PORT",
    "CENTER_WIREGUARD_ADDRESS": "WIREGUARD_ADDRESS",
    "CENTER_WIREGUARD_PORT": "WIREGUARD_PORT",
    "CENTER_PORT": "UI_PORT",
}

DOCKER = """#!/bin/sh
[ "$1" != version ] || echo 29.0.0
"""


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
        docker.write_text(DOCKER)
        docker.chmod(0o755)
        # Nothing here may change the machine that runs the tests.
        self.changes = self.folder / "changes"
        for name in ("apt-get", "dnf", "ip"):
            (programs / name).write_text(f"#!/bin/sh\necho {name} >>'{self.changes}'\n")
            (programs / name).chmod(0o755)
        self.environment = {
            name: value
            for name, value in os.environ.items()
            if name not in RENAMED and name not in RENAMED.values()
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
        for name in ("install.sh", "common.sh", "project.sh", "packages.sh", "auto-update.sh"):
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

    def release(self, version, status=3):
        run = self.origin / "deploy" / "run.sh"
        run.write_text(f"#!/bin/sh\necho building {version}\nexit {status}\n")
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

    def test_only_the_owner_of_the_folder_can_change_the_settings(self):
        """Or whoever ran it with sudo could have root start something else at the next
        update."""
        given = self.folder / "given"
        chown = self.folder / "bin" / "chown"
        chown.write_text(f"#!/bin/sh\necho \"$@\" >>'{given}'\n")
        chown.chmod(0o755)
        self.install("--without-pull", SUDO_UID="12345", SUDO_GID="12345")
        self.assertEqual(self.env.stat().st_uid, self.checkout.stat().st_uid)
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)
        self.assertFalse(given.exists(), "it gave the file to somebody else")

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
        old = "# mine\nCONTROL_CENTER_HOST=control.example.com\nCOMPOSE_FILE=mine.yaml\n"
        self.env.write_text(old)
        self.assertEqual(self.install()[0], 3)
        self.assertEqual(self.env.read_text(), old)

    def test_forgets_the_old_name_of_the_compose_file(self):
        for end in ("\n", "\r\n"):
            with self.subTest(end):
                rest = "# mine\nCONTROL_CENTER_HOST=control.example.com\n"
                self.env.write_text(f"COMPOSE_FILE=compose.center.yaml{end}{rest}")
                self.assertEqual(self.install()[0], 3)
                self.assertEqual(self.env.read_text(), rest)

    def test_gives_old_settings_their_new_names(self):
        def env(names):
            return (
                f"# {names['CENTER_HOST']} is mine\n"
                f"{names['CENTER_HOST']}=control.example.com\n"
                f"  export {names['CENTER_BOXES_BIND']} = '0.0.0.0' # open\n"
                f"{names['CENTER_SSH_PORT']}=2200\n{names['CENTER_SSH_PORT']}=2223\n"
                f"{names['CENTER_WIREGUARD_ADDRESS']}=10.99.0.1\r\n"
                f"{names['CENTER_WIREGUARD_PORT']}=51821\n"
                f"{names['CENTER_PORT']}=${{{names['CENTER_PORT']}:-8091}}\n"
                "OTHER_CENTER_HOST=kept\n"
            )

        self.env.write_bytes(env({name: name for name in RENAMED}).encode())
        self.env.chmod(0o600)
        status, output = self.install()
        self.assertEqual(status, 3, output)
        self.assertIn("new names", output)
        self.assertEqual(self.env.read_bytes().decode(), env(RENAMED))
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("new names", self.install()[1])

    def test_with_both_names_no_value_is_lost(self):
        for text, expected in (
            ("BOXES_BIND=\nCENTER_BOXES_BIND=0.0.0.0\n", "BOXES_BIND=0.0.0.0\n"),
            ("BOXES_BIND=0.0.0.0\nCENTER_BOXES_BIND=\n", "BOXES_BIND=0.0.0.0\n"),
            ("CENTER_PORT=8091\nUI_PORT='8091'\n", "UI_PORT='8091'\n"),
        ):
            with self.subTest(text):
                self.env.write_text(text)
                status, output = self.install()
                self.assertEqual(status, 3, output)
                self.assertEqual(self.env.read_text(), expected)
        both = "CENTER_HOST=x.example\nCENTER_PORT=8091\nUI_PORT=8090\n"
        self.env.write_text(both)
        status, output = self.install()
        self.assertEqual(status, 1, output)
        self.assertIn("CENTER_PORT is now UI_PORT", output)
        self.assertNotIn("building", output)
        self.assertEqual(self.env.read_text(), both)

    def test_takes_old_names_from_the_environment(self):
        self.env.write_text("CENTER_HOST=old.example.com\nCENTER_PORT=8091\n")
        status, output = self.install(
            CENTER_HOST="new.example.com", CENTER_PORT="8092", UI_PORT="8093"
        )
        self.assertEqual(status, 3, output)
        self.assertEqual(
            self.env.read_text(), "CONTROL_CENTER_HOST=new.example.com\nUI_PORT=8093\n"
        )
        status, output = self.install(CENTER_HOST="127.0.0.1")
        self.assertEqual(status, 1, output)

    def test_refuses_the_command_that_is_for_a_box(self):
        status, output = self.install(
            CONTROL_CENTER_HOST="10.77.0.1", CONTROL_CENTER_JOIN_CODE="s4mb1-AAAA"
        )
        self.assertEqual(status, 1, output)
        self.assertIn("folder of the proxy", output)
        self.assertFalse(self.env.exists())

    def test_takes_settings_from_the_environment(self):
        status, output = self.install(CONTROL_CENTER_HOST="control.example.com", UI_PORT="")
        self.assertEqual(status, 3, output)
        lines = self.env.read_text().splitlines()
        self.assertIn("CONTROL_CENTER_HOST=control.example.com", lines)
        self.assertIn("UI_PORT=8090", lines)
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)
        self.install(UI_PORT="8091")
        lines = self.env.read_text().splitlines()
        self.assertIn("CONTROL_CENTER_HOST=control.example.com", lines)
        self.assertIn("UI_PORT=8091", lines)

    def test_checks_the_host(self):
        self.install()
        before = self.env.read_text()
        for bad in ("https://x.example", "x.example:7443", "x y", "a\nUI_PORT=1"):
            with self.subTest(bad):
                status, output = self.install(CONTROL_CENTER_HOST=bad)
                self.assertEqual(status, 1, output)
                self.assertIn("a name or an address only", output)
                self.assertNotIn("building", output)
                self.assertEqual(self.env.read_text(), before)
        for good in ("x.example", "192.0.2.1", "2001:db8::1"):
            with self.subTest(good):
                self.assertEqual(self.install(CONTROL_CENTER_HOST=good)[0], 3)
        for bad in ("localhost", "127.0.0.1", "::1"):
            with self.subTest(bad):
                status, output = self.install(CONTROL_CENTER_HOST=bad)
                self.assertEqual(status, 1, output)
                self.assertIn("172.17.0.1", output)
                self.assertNotIn("building", output)
        self.env.write_text("CONTROL_CENTER_HOST=https://x.example\n")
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
        self.assertIn("CONTROL_CENTER_HOST=control.example.com", lines)

    def test_sets_the_first_password_and_says_how_it_is_updated(self):
        # Not root, and nobody to ask, so it cannot switch automatic updates on.
        user = self.folder / "bin" / "id"
        user.write_text("#!/bin/sh\necho 1000\n")
        user.chmod(0o755)
        given = self.folder / "given"
        self.release("new", status=0)

        for has_password, settings, options, said, stored, updates in (
            (0, {"UI_PASSWORD": "from the environment"}, (), "the one you set", None, 1),
            (3, {}, (), "none yet", None, 1),
            (3, {"UI_PASSWORD": "from the environment"}, (), "the one in UI_PASSWORD",
             "from the environment\n", 1),
            (3, {}, ("--without-auto-update",), "none yet", None, 0),
        ):  # fmt: skip
            with self.subTest(said=said, options=options):
                self.env.unlink(missing_ok=True)
                given.unlink(missing_ok=True)
                (self.folder / "bin" / "docker").write_text(
                    f"{DOCKER}case $* in\n"
                    f"*--is-set) exit {has_password} ;;\n"
                    f"*--first) cat >'{given}' ;;\n"
                    "esac\n"
                )
                status, output = self.install(*options, **settings)
                self.assertEqual(status, 0, output)
                self.assertIn(f"Password: {said}", output)
                self.assertNotIn("from the environment", output + self.env.read_text())
                self.assertEqual(given.read_text() if given.exists() else None, stored)
                self.assertIn(f"\nAUTO_UPDATE={updates}\n", self.env.read_text())
                self.assertIn("Updates:  by hand", output)
                self.assertEqual("auto-update.sh on" in output, updates == 1)

    def test_shows_a_random_password_once_in_a_terminal(self):
        self.release("new", status=0)
        given = self.folder / "given"
        (self.folder / "bin" / "docker").write_text(
            f"{DOCKER}case $* in\n*--is-set) exit 3 ;;\n*--first) cat >'{given}' ;;\nesac\n"
        )
        ours, terminal = pty.openpty()
        self.addCleanup(os.close, ours)
        subprocess.run(
            ("./deploy/install.sh", "--without-auto-update"),
            cwd=self.checkout,
            env=self.environment | {"CONTROL_CENTER_HOST": "control.example.com"},
            stdin=terminal,
            stdout=terminal,
            stderr=terminal,
            timeout=30,
            check=True,
        )
        os.close(terminal)
        output = b""
        while b"Updates:" not in output:
            output += os.read(ours, 65536)
        password = given.read_text().strip()
        self.assertRegex(password, "^[0-9a-f]{32}$")
        self.assertEqual(output.decode().count(password), 1)
        self.assertNotIn(password, self.env.read_text())

    def test_leaves_a_docker_that_will_not_do_as_it_is(self):
        docker = self.folder / "bin" / "docker"
        too_old = [
            (f'[ "$1" = compose ] || echo "{version}"', "has to be 25 or newer")
            for version in ("24.0.7", "9.1", "", "dev")
        ]
        for script, reason in (('[ "$1" != compose ]', "without Compose"), *too_old):
            with self.subTest(script):
                docker.write_text(f"#!/bin/sh\n{script}\n")
                status, output = self.install()
                self.assertEqual(status, 1, output)
                self.assertIn(reason, output)
                self.assertFalse(self.changes.exists())
                self.assertFalse((self.checkout / ".env").exists())

    def test_an_update_changes_nothing_else_on_the_machine(self):
        """Also not if Docker is older than a new installation needs."""
        (self.folder / "bin" / "docker").write_text("#!/bin/sh\n")
        (self.checkout / ".env").write_text("UI_PASSWORD=mine-and-long\n")
        status, output = self.install("--without-pull")
        self.assertEqual(status, 3, output)
        self.assertFalse(self.changes.exists())

    def test_without_root_it_says_how_to_install_docker(self):
        # Every program but Docker, which this machine may have.
        programs = self.folder / "few"
        programs.mkdir()
        for name in ("sh", "dirname", "basename", "id", "sed", "grep", "git"):
            (programs / name).symlink_to(shutil.which(name))
        (programs / "id").unlink()
        (programs / "id").write_text("#!/bin/sh\necho 1000\n")
        (programs / "id").chmod(0o755)
        status, output = self.install("--without-pull", PATH=str(programs))
        self.assertEqual(status, 1, output)
        self.assertIn("sudo ./deploy/install.sh", output)
        self.assertFalse(self.changes.exists())

    def test_stops_at_a_short_password(self):
        status, output = self.install(UI_PASSWORD="eleven-long")
        self.assertEqual(status, 1, output)
        self.assertIn("at least 12", output)
        self.assertNotIn("eleven-long", output)
        self.assertNotIn("building", output)

    def test_unknown_option(self):
        status, output = self.install("--without-help")
        self.assertEqual(status, 1)
        self.assertIn("--without-pull", output)


if __name__ == "__main__":
    unittest.main()
