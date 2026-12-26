import hashlib
import json
import os
import unittest

import play_release as play

NOTES = json.load(open(os.path.join(os.path.dirname(__file__), "../../docs/google-play/time/whats-new.json"), encoding="utf8"))
BUNDLE = b"bundle"


class Google:
    """Answers like Play; remembers what was asked."""

    def __init__(self, held=("1070",), languages=("az-AZ", "ru-RU", "en-US"), uploaded=None, refuse=None):
        self.asked, self.held, self.spoken, self.refuse = [], held, languages, refuse
        self.uploaded = uploaded or {"versionCode": 1072, "sha256": hashlib.sha256(BUNDLE).hexdigest()}

    def __call__(self, method, url, token=None, body=None, **more):
        path = url.replace(play.API, "").replace(play.APP, "")
        self.asked.append((method, path, body))
        if self.refuse and self.refuse in path:
            raise play.Refused("no")
        if path == "/edits":
            return {"id": "e1"}
        if path.endswith("/listings"):
            return {"listings": [{"language": one} for one in self.spoken]}
        if path.endswith("/tracks"):
            return {"tracks": [{"track": "production", "releases": [{"name": "1.0.0", "versionCodes": list(self.held), "status": "completed"}]}]}
        return self.uploaded if path.startswith("/upload") else {}

    def did(self, what):
        return [one for one in self.asked if what in one[1]]


class Send(unittest.TestCase):
    def send(self, google, code=1072):
        with play.Play("token", google) as edit:
            return edit.send(BUNDLE, code, NOTES)

    def test_uploads_the_bundle_and_sends_it_to_review_with_notes_in_every_language_of_the_listing(self):
        google = Google()
        self.send(google)
        release = google.did("/tracks/production")[0][2]["releases"][0]
        self.assertEqual((release["versionCodes"], release["status"]), (["1072"], "completed"))
        self.assertEqual({one["language"]: one["text"] for one in release["releaseNotes"]}, {"az-AZ": NOTES["az"], "ru-RU": NOTES["ru"], "en-US": NOTES["en"]})
        self.assertEqual([one[1] for one in google.asked][-2:], ["/edits/e1:validate", "/edits/e1:commit"])
        self.assertFalse([one for one in google.asked if one[0] == "DELETE"])

    def test_commits_nothing_when_anything_is_wrong_and_drops_the_edit(self):
        for google, code in ((Google(held=("1072",)), 1072), (Google(languages=("tr-TR",)), 1072), (Google(uploaded={"versionCode": 1071, "sha256": "x"}), 1072), (Google(refuse=":validate"), 1072)):
            with self.assertRaises(play.Refused):
                self.send(google, code)
            self.assertFalse(google.did(":commit"))
            self.assertEqual(google.asked[-1][0], "DELETE")

    def test_reading_the_state_leaves_nothing_behind(self):
        google = Google()
        with play.Play("token", google) as edit:
            self.assertEqual(play.described(edit.tracks()[0]["releases"][0]), "1.0.0 [1070] completed")
        self.assertEqual({one[0] for one in google.asked}, {"POST", "GET", "DELETE"})
        self.assertFalse(google.did(":commit"))

    def test_the_notes_fit_what_google_takes(self):
        self.assertEqual(set(NOTES), {"az", "ru", "en"})
        self.assertTrue(all(0 < len(text) <= play.NOTE_MAX for text in NOTES.values()))


class SignIn(unittest.TestCase):
    def test_trades_githubs_word_for_a_token_of_play_alone(self):
        asked = []

        def http(method, url, token=None, body=None, **_):
            asked.append((url, token, body))
            return [{"value": "gh"}, {"access_token": "fed"}, {"accessToken": "play"}][len(asked) - 1]

        self.assertEqual(play.sign_in({"ACTIONS_ID_TOKEN_REQUEST_URL": "https://github.example/token?v=1", "ACTIONS_ID_TOKEN_REQUEST_TOKEN": "run"}, http), "play")
        self.assertIn(play.PROVIDER, asked[0][0])
        self.assertEqual((asked[1][2]["subjectToken"], asked[2][1], asked[2][2]["scope"]), ("gh", "fed", [play.SCOPE]))


if __name__ == "__main__":
    unittest.main()
