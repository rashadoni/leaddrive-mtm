"""LeadDrive Time in Google Play, from GitHub itself (.github/workflows/play-time-release.yml).

Three actions:
  status  what each track holds and which languages the listing has; writes nothing (the edit it opens is deleted);
  send    uploads the bundle, makes it the production release with the notes of docs/google-play/time/whats-new.json and
          sends it to Google's review. Only after the owner's word;
  data-safety  writes the store's «Data safety» form as docs/google-play/time/data-safety.csv says. Google has no way to read
          the form back: the file is what it holds. Only after the owner's word.

There is no key. GitHub signs who is running, Google trades that for a token of the service account for half an hour, and
accepts it only from this workflow on `main` (the condition of the provider; how it was set up — docs/google-play/time/README.md).
"""
import csv
import hashlib
import io
import json
import os
import sys
import urllib.error
import urllib.request

PACKAGE = "com.leaddrive.attendance"
PROJECT_NUMBER = "887681841081"
PROVIDER = f"projects/{PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/providers/leaddrive-mtm"
ACCOUNT = "play-upload@leaddrive-mtm.iam.gserviceaccount.com"
API = "https://androidpublisher.googleapis.com"
APP = f"/androidpublisher/v3/applications/{PACKAGE}"
SCOPE = "https://www.googleapis.com/auth/androidpublisher"
NOTE_MAX = 500


class Refused(Exception):
    """Google said no; the text is Google's."""


def call(method, url, token=None, body=None, content_type="application/json", timeout=120):
    data = body if isinstance(body, bytes) or body is None else json.dumps(body).encode("utf8")
    headers = {"Content-Type": content_type} if data is not None else {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=headers), timeout=timeout) as answer:
            text = answer.read().decode("utf8")
    except urllib.error.HTTPError as error:
        text = error.read().decode("utf8", "replace")
        try:
            said = json.loads(text)
            said = said.get("error_description") or (said["error"]["message"] if isinstance(said.get("error"), dict) else said.get("error"))
        except (ValueError, KeyError, AttributeError):
            said = text[:300]
        raise Refused(f"{method} {url.split('?')[0]}: HTTP {error.code}: {said}") from None
    return json.loads(text) if text.strip() else {}


def sign_in(env=os.environ, http=call):
    """GitHub's word about this run -> Google's short token -> the service account's token for Play alone."""
    github = http("GET", f"{env['ACTIONS_ID_TOKEN_REQUEST_URL']}&audience=https://iam.googleapis.com/{PROVIDER}", env["ACTIONS_ID_TOKEN_REQUEST_TOKEN"])["value"]
    print(f"::add-mask::{github}")
    federated = http("POST", "https://sts.googleapis.com/v1/token", None, {
        "grantType": "urn:ietf:params:oauth:grant-type:token-exchange", "audience": f"//iam.googleapis.com/{PROVIDER}", "scope": "https://www.googleapis.com/auth/cloud-platform",
        "requestedTokenType": "urn:ietf:params:oauth:token-type:access_token", "subjectTokenType": "urn:ietf:params:oauth:token-type:jwt", "subjectToken": github})["access_token"]
    print(f"::add-mask::{federated}")
    token = http("POST", f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{ACCOUNT}:generateAccessToken", federated, {"scope": [SCOPE], "lifetime": "1800s"})["accessToken"]
    print(f"::add-mask::{token}")
    return token


def notes_for(languages, notes):
    """The listing says «az-AZ», the notes are kept by «az»: each language of the listing gets its own, none is left out."""
    chosen = []
    for language in languages:
        text = notes.get(language.split("-")[0].lower())
        if not text:
            raise Refused(f"There are no release notes in {language}, and the listing has it")
        if len(text) > NOTE_MAX:
            raise Refused(f"The notes in {language} are {len(text)} characters; Google takes {NOTE_MAX}")
        chosen.append({"language": language, "text": text})
    if not chosen:
        raise Refused("The listing has no language")
    return chosen


def data_safety(text):
    """What the form says, checked before Google hears it: {type: {collected, shared, optional, ephemeral, purposes}}."""
    header, *rows = list(csv.reader(io.StringIO(text)))
    if header != ["Question ID (machine readable)", "Response ID (machine readable)", "Response value", "Answer requirement", "Human-friendly question label"] or any(len(row) != 5 for row in rows):
        raise Refused("data-safety.csv is not the file Google exports")
    said = {(question, answer): value for question, answer, value, *_ in rows if value}
    types = {answer: {"collected": False, "shared": False, "optional": None, "ephemeral": None, "purposes": set()} for (question, answer) in said if question.startswith("PSL_DATA_TYPES_")}
    for (question, answer), value in said.items():
        if not question.startswith("PSL_DATA_USAGE_RESPONSES:"):
            continue
        _, name, part = question.split(":")
        if name not in types:
            raise Refused(f"{name} is answered and not declared")
        one = types[name]
        if part == "PSL_DATA_USAGE_COLLECTION_AND_SHARING":
            one["collected" if answer.endswith("COLLECTED") else "shared"] = value == "TRUE"
        elif part == "PSL_DATA_USAGE_EPHEMERAL":
            one["ephemeral"] = value == "TRUE"
        elif part == "DATA_USAGE_USER_CONTROL":
            one["optional"] = answer.endswith("OPTIONAL")
        elif part == "DATA_USAGE_COLLECTION_PURPOSE":
            one["purposes"].add(answer)
    for name, one in types.items():
        if not one["collected"] or one["optional"] is None or one["ephemeral"] is None or not one["purposes"]:
            raise Refused(f"{name} is declared and not answered in full")
    return types


def described(release):
    share = f" {round(release['userFraction'] * 100)}%" if release.get("userFraction") else ""
    return f"{release.get('name', '—')} [{', '.join(release.get('versionCodes', [])) or 'no build'}] {release.get('status')}{share}"


class Play:
    def __init__(self, token, http=call):
        self.token, self.http, self.edit = token, http, None

    def ask(self, method, path, body=None, **more):
        return self.http(method, f"{API}{path}", self.token, body, **more)

    def __enter__(self):
        self.edit = self.ask("POST", f"{APP}/edits", {})["id"]
        return self

    def __exit__(self, *_):
        # An edit that was not committed changes nothing; leaving it open would only expire later.
        if self.edit:
            try:
                self.ask("DELETE", f"{APP}/edits/{self.edit}")
            except Refused:
                pass

    def tracks(self):
        return self.ask("GET", f"{APP}/edits/{self.edit}/tracks").get("tracks", [])

    def languages(self):
        return [one["language"] for one in self.ask("GET", f"{APP}/edits/{self.edit}/listings").get("listings", [])]

    def send(self, bundle, version_code, notes):
        texts = notes_for(self.languages(), notes)
        held = [int(code) for track in self.tracks() for release in track.get("releases", []) for code in release.get("versionCodes", [])]
        if held and version_code <= max(held):
            raise Refused(f"Google Play holds {max(held)} already; {version_code} is not newer")
        uploaded = self.ask("POST", f"/upload{APP}/edits/{self.edit}/bundles?uploadType=media", bundle, content_type="application/octet-stream", timeout=900)
        if uploaded.get("versionCode") != version_code or uploaded.get("sha256") != hashlib.sha256(bundle).hexdigest():
            raise Refused(f"Google received something else: {uploaded}")
        self.ask("PUT", f"{APP}/edits/{self.edit}/tracks/production", {"track": "production", "releases": [{"versionCodes": [str(version_code)], "status": "completed", "releaseNotes": texts}]})
        self.ask("POST", f"{APP}/edits/{self.edit}:validate")
        self.ask("POST", f"{APP}/edits/{self.edit}:commit")
        self.edit = None
        return texts


def main(argv):
    action = argv[0] if argv else ""
    if action not in ("status", "send", "data-safety"):
        raise Refused("play_release.py status | send <bundle.aab> <versionCode> <notes.json> | data-safety <data-safety.csv>")
    if action == "data-safety":
        with open(argv[1], encoding="utf8") as file:
            text = file.read()
        types = data_safety(text)
        call("POST", f"{API}{APP}/dataSafety", sign_in(), {"safetyLabels": text})
        print(f"Google took the «Data safety» form: {len(types)} types — {', '.join(sorted(types))}")
        return
    with Play(sign_in()) as play:
        if action == "send":
            with open(argv[1], "rb") as file:
                bundle = file.read()
            with open(argv[3], encoding="utf8") as file:
                notes = json.load(file)
            texts = play.send(bundle, int(argv[2]), notes)
            print(f"Sent to Google's review: {argv[2]}, notes in {', '.join(one['language'] for one in texts)}")
        else:
            print("Listing:", ", ".join(play.languages()))
            for track in play.tracks():
                for release in track.get("releases", []):
                    print(f"{track['track']}: {described(release)}")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except Refused as error:
        sys.exit(f"::error::{error}")
