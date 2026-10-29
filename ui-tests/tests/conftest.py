"""Shared Selenium fixtures for the Baltic Nexus UI tests."""
import base64
import os
import re
import time

import pytest
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait

BASE_URL = os.environ.get("BASE_URL", "https://balticnexus.dpdns.org").rstrip("/")
SHOT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "screenshots")
HEADLESS = os.environ.get("HEADLESS", "1") == "1"
PAUSE = float(os.environ.get("PAUSE", "0"))   # demo mode: seconds to hold after each screenshot
os.makedirs(SHOT_DIR, exist_ok=True)


@pytest.fixture
def driver(request):
    """A fresh Chrome window per test, so tests never share state."""
    opts = Options()
    if HEADLESS:
        opts.add_argument("--headless=new")
    opts.add_argument("--window-size=1440,900")
    opts.add_argument("--lang=en-US")
    opts.add_experimental_option("prefs", {"intl.accept_languages": "en-US,en"})
    drv = webdriver.Chrome(options=opts)
    drv.implicitly_wait(0)
    drv.shots = []          # screenshots taken during this test
    yield drv
    drv.quit()


@pytest.fixture
def open_page(driver):
    def _open(path="/"):
        driver.get(BASE_URL + path)
        WebDriverWait(driver, 20).until(
            lambda d: d.execute_script("return document.readyState") == "complete")
        return driver
    return _open


@pytest.fixture
def wait(driver):
    return WebDriverWait(driver, 20)


@pytest.fixture
def shot(driver, request):
    """Save a numbered screenshot for the current test: shot('after-search')."""
    test = re.sub(r"[^a-z0-9_]+", "_", request.node.name.lower())
    def _shot(label):
        n = len(driver.shots) + 1
        path = os.path.join(SHOT_DIR, f"{test}__{n:02d}_{label}.png")
        driver.save_screenshot(path)
        driver.shots.append(path)
        if PAUSE:
            time.sleep(PAUSE)
        return path
    return _shot


def h1_text(driver):
    return driver.find_element(By.TAG_NAME, "h1").text.strip()


def event_count(driver):
    """Reads the 'N events' counter shown above the event list."""
    txt = driver.execute_script("""
        const el = [...document.querySelectorAll('main *')]
            .find(e => e.children.length === 0 && /^\\d+ events?$/i.test(e.textContent.trim()));
        return el ? el.textContent.trim() : null;""")
    return int(txt.split()[0]) if txt else None


# --- embed every screenshot of a test into the pytest-html report ---------
@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    report = outcome.get_result()
    if report.when != "call":
        return
    drv = item.funcargs.get("driver")
    if drv is None:
        return
    try:
        if not report.passed:                      # always capture the failure state
            path = os.path.join(SHOT_DIR, re.sub(r"[^a-z0-9_]+", "_", item.name.lower()) + "__FAILED.png")
            drv.save_screenshot(path)
            drv.shots.append(path)
    except Exception:
        pass
    pytest_html = item.config.pluginmanager.getplugin("html")
    if pytest_html is None:
        return
    extras = getattr(report, "extras", [])
    for path in drv.shots:
        with open(path, "rb") as fh:
            extras.append(pytest_html.extras.image(base64.b64encode(fh.read()).decode(), os.path.basename(path)))
    report.extras = extras
