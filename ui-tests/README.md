# Baltic Nexus – Selenium UI tests

Automated UI tests for https://balticnexus.dpdns.org written with Selenium WebDriver
and pytest. All tests are read-only: they navigate, click, type into filters and check
client-side validation. No form is submitted, so nothing is created on the live site and
no e-mail is sent.

## Run

```
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m pytest
```

Results: `reports/report.html` (with embedded screenshots) and `screenshots/`.

Options (environment variables):

| Variable | Default | Effect |
|---|---|---|
| `BASE_URL` | https://balticnexus.dpdns.org | Site under test |
| `HEADLESS` | `1` | `0` shows the Chrome window |
| `PAUSE` | `0` | Seconds to hold after each screenshot (demo mode) |

## CI

`.github/workflows/ui-tests.yml` runs the suite on GitHub Actions every Monday, on any push to
main that changes `ui-tests/`, and on demand from the Actions tab (Run workflow). The HTML
report and screenshots are attached to each run as the `ui-test-report` artifact.
