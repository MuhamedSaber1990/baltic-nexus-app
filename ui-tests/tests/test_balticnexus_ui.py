"""Selenium UI tests for https://balticnexus.dpdns.org

All tests are read-only: they navigate, click, type into filters and check
client-side validation. No form is submitted with real data, so nothing is
created on the live site and no e-mail is sent.
"""
import pytest
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support import expected_conditions as EC

from conftest import BASE_URL, event_count, h1_text


def link(driver, text, scope="header"):
    return driver.find_element(By.XPATH, f"//{scope}//a[normalize-space()='{text}']")


def button(driver, text):
    return driver.find_element(By.XPATH, f"//button[normalize-space()='{text}']")


def first_event_title(driver):
    """Title of the first event card, so searches use whatever is live right now."""
    return driver.execute_script("""
        return [...document.querySelectorAll("main a[href^='/events/']")]
            .map(a => a.textContent.trim())
            .find(t => t && t !== 'Add an event' && !t.startsWith('Details'));""")


def wait_for_events(wait, minimum=0):
    """Wait until the event list has finished loading and shows a counter."""
    wait.until(lambda d: event_count(d) is not None and
               "Loading" not in d.find_element(By.TAG_NAME, "main").text and
               event_count(d) >= minimum)


# --------------------------------------------------------------- home -------
@pytest.mark.navigation
def test_tc01_home_page_loads(open_page, wait, shot):
    d = open_page("/")
    wait.until(EC.visibility_of_element_located((By.TAG_NAME, "h1")))
    assert d.title == "Baltic Nexus"
    assert h1_text(d) == "Where Lithuanian startups, investors and companies meet"
    # the header's Sign in link is rendered after client-side hydration
    sign_in = wait.until(EC.visibility_of_element_located(
        (By.XPATH, "//header//a[normalize-space()='Sign in']")))
    assert "/login" in sign_in.get_attribute("href")
    shot("home")


@pytest.mark.navigation
def test_tc02_header_navigation(open_page, wait, shot):
    d = open_page("/")
    link(d, "Events").click()
    wait.until(EC.url_to_be(BASE_URL + "/events"))
    wait.until(EC.text_to_be_present_in_element((By.TAG_NAME, "h1"), "Lithuanian ecosystem events"))
    shot("events_page")
    link(d, "Organizations").click()
    wait.until(EC.url_to_be(BASE_URL + "/organizations"))
    wait.until(EC.text_to_be_present_in_element((By.TAG_NAME, "h1"), "Organizations"))
    shot("organizations_page")
    d.find_element(By.XPATH, "//header//a[@href='/']").click()
    wait.until(EC.url_to_be(BASE_URL + "/"))
    assert "startups, investors and companies" in h1_text(d)


@pytest.mark.navigation
def test_tc03_home_shows_live_counters(open_page, wait, shot):
    d = open_page("/")
    wait.until(EC.presence_of_element_located((By.TAG_NAME, "dl")))
    terms = [t.text.strip().lower() for t in d.find_elements(By.CSS_SELECTOR, "main dt")]
    values = [v.text.strip() for v in d.find_elements(By.CSS_SELECTOR, "main dd")]
    # the labels follow the number, e.g. "1 organization" / "3 organizations"
    assert [t.rstrip("s") for t in terms[:3]] == ["upcoming event", "organization", "member"]
    assert all(v.isdigit() for v in values[:3])
    d.execute_script("document.querySelector('main dl').scrollIntoView({block:'center'})")
    shot("counters")


@pytest.mark.navigation
def test_tc04_upcoming_event_opens_detail_page(open_page, wait, shot):
    d = open_page("/")
    cards = wait.until(EC.presence_of_all_elements_located(
        (By.CSS_SELECTOR, "aside a[href^='/events/']")))
    first = cards[0]
    href = first.get_attribute("href")
    card_text = first.text
    shot("upcoming_list")
    first.click()
    wait.until(EC.url_to_be(href))
    title = wait.until(EC.visibility_of_element_located((By.TAG_NAME, "h1"))).text.strip()
    assert title and title in card_text
    shot("event_detail")


# -------------------------------------------------------------- events ------
@pytest.mark.events
def test_tc05_event_list_loads(open_page, wait, shot):
    d = open_page("/events")
    wait_for_events(wait, minimum=1)
    cards = d.find_elements(By.XPATH, "//main//a[normalize-space()='Details ↗']")
    assert len(cards) == event_count(d)
    shot("event_list")


@pytest.mark.events
def test_tc06_search_finds_matching_event(open_page, wait, shot):
    d = open_page("/events")
    wait_for_events(wait, minimum=1)
    total = event_count(d)
    box = d.find_element(By.CSS_SELECTOR, "input[placeholder^='Search events']")
    title = first_event_title(d)
    box.send_keys(title)
    wait.until(lambda drv: event_count(drv) is not None and event_count(drv) < total)
    assert event_count(d) >= 1
    assert title in d.find_element(By.TAG_NAME, "main").text
    shot("search_by_title")


@pytest.mark.events
def test_tc07_search_without_matches_shows_zero(open_page, wait, shot):
    d = open_page("/events")
    wait_for_events(wait, minimum=1)
    box = d.find_element(By.CSS_SELECTOR, "input[placeholder^='Search events']")
    box.send_keys("zzqx-no-such-event")
    wait.until(lambda drv: event_count(drv) == 0)
    assert not d.find_elements(By.XPATH, "//main//a[normalize-space()='Details ↗']")
    shot("search_no_results")
    box.send_keys(Keys.CONTROL, "a")
    box.send_keys(Keys.DELETE)
    wait.until(lambda drv: (event_count(drv) or 0) >= 1)
    shot("search_cleared")


@pytest.mark.events
def test_tc08_quick_date_filter_fills_range(open_page, wait, shot):
    d = open_page("/events")
    wait_for_events(wait)
    button(d, "Next 7 days").click()
    frm = d.find_element(By.XPATH, "//label[contains(.,'From')]//input | //input[@aria-label='From']")
    to = d.find_element(By.XPATH, "//label[contains(.,'To')]//input | //input[@aria-label='To']")
    wait.until(lambda drv: frm.get_attribute("value") and to.get_attribute("value"))
    assert frm.get_attribute("value") <= to.get_attribute("value")
    shot("next_7_days")


@pytest.mark.events
def test_tc09_format_checkbox_toggles(open_page, wait, shot):
    d = open_page("/events")
    wait_for_events(wait)
    box = d.find_element(By.XPATH, "//input[@type='checkbox'][following-sibling::*[normalize-space()='In person'] or ancestor::label[contains(.,'In person')]]")
    assert not box.is_selected()
    d.execute_script("arguments[0].scrollIntoView({block:'center'})", box)
    box.click()
    wait.until(lambda drv: box.is_selected())
    wait_for_events(wait)
    shot("in_person_checked")
    box.click()
    wait.until(lambda drv: not box.is_selected())


# --------------------------------------------------------------- login ------
@pytest.mark.login
def test_tc10_login_form_structure(open_page, wait, shot):
    d = open_page("/login")
    email = wait.until(EC.visibility_of_element_located((By.ID, "login-email")))
    assert h1_text(d) == "Sign in or create an account"
    assert email.get_attribute("type") == "email"
    assert email.get_attribute("required") is not None
    assert button(d, "Email me a code").get_attribute("type") == "submit"
    shot("login_form")


@pytest.mark.login
def test_tc11_login_buttons_disabled_until_email_entered(open_page, wait, shot):
    d = open_page("/login")
    email = wait.until(EC.visibility_of_element_located((By.ID, "login-email")))
    code_btn, pwd_btn = button(d, "Email me a code"), button(d, "Use my password")
    assert not code_btn.is_enabled() and not pwd_btn.is_enabled()
    assert d.execute_script("return arguments[0].validity.valueMissing", email) is True
    shot("empty_email_buttons_disabled")
    email.send_keys("ui.test@example.com")
    wait.until(lambda drv: code_btn.is_enabled() and pwd_btn.is_enabled())
    shot("email_typed_buttons_enabled")
    email.clear()   # nothing is submitted


@pytest.mark.login
def test_tc12_login_rejects_malformed_email(open_page, wait, shot):
    d = open_page("/login")
    email = wait.until(EC.visibility_of_element_located((By.ID, "login-email")))
    email.send_keys("not-an-email")
    button(d, "Email me a code").click()
    assert d.execute_script("return arguments[0].validity.typeMismatch", email) is True
    assert d.execute_script("return arguments[0].validationMessage", email) != ""
    assert d.current_url.startswith(BASE_URL + "/login")
    shot("malformed_email_blocked")


@pytest.mark.login
def test_tc13_password_option_reveals_password_field(open_page, wait, shot):
    d = open_page("/login")
    email = wait.until(EC.visibility_of_element_located((By.ID, "login-email")))
    assert not d.find_elements(By.CSS_SELECTOR, "input[type='password']")
    email.send_keys("ui.test@example.com")   # reserved test domain; never submitted
    button(d, "Use my password").click()
    pwd = wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, "input[type='password']")))
    assert pwd.is_enabled()
    assert "ui.test@example.com" in d.find_element(By.TAG_NAME, "main").text
    assert not button(d, "Sign in").is_enabled()      # disabled until a password is typed
    shot("password_step")
    button(d, "change").click()                        # back to the e-mail step
    wait.until(EC.visibility_of_element_located((By.ID, "login-email")))
    assert not d.find_elements(By.CSS_SELECTOR, "input[type='password']")
    shot("back_to_email_step")


# ------------------------------------------------------- access & pages -----
@pytest.mark.navigation
@pytest.mark.parametrize("path", ["/organizations", "/govilnius", "/events/new"])
def test_tc14_members_only_pages_ask_to_sign_in(open_page, wait, shot, path):
    d = open_page(path)
    wait.until(EC.visibility_of_element_located(
        (By.XPATH, "//main//a[normalize-space()='Sign in'] | //main//*[contains(text(),'Sign in to')]")))
    assert "Sign in" in d.find_element(By.TAG_NAME, "main").text
    shot("sign_in_required")


@pytest.mark.navigation
def test_tc15_footer_about_link(open_page, wait, shot):
    d = open_page("/")
    about = d.find_element(By.XPATH, "//footer//a[normalize-space()='About'] | //nav[@aria-label='Legal and contact']//a[normalize-space()='About']")
    d.execute_script("arguments[0].scrollIntoView({block:'center'})", about)
    about.click()
    wait.until(EC.url_to_be(BASE_URL + "/about"))
    assert h1_text(d) == "About Baltic Nexus"
    shot("about_page")


@pytest.mark.navigation
def test_tc16_unknown_url_shows_404(open_page, wait, shot):
    d = open_page("/this-page-does-not-exist")
    wait.until(EC.visibility_of_element_located((By.TAG_NAME, "h1")))
    assert h1_text(d) == "404"
    assert "could not be found" in d.find_element(By.TAG_NAME, "body").text
    shot("not_found")


# ------------------------------------------------------------ language ------
@pytest.mark.i18n
def test_tc17_language_switch_en_lt(open_page, wait, shot):
    d = open_page("/")
    button(d, "LT").click()
    wait.until(EC.text_to_be_present_in_element((By.TAG_NAME, "h1"), "Kur susitinka"))
    assert d.find_element(By.TAG_NAME, "html").get_attribute("lang") == "lt"
    assert "Renginiai" in d.find_element(By.CSS_SELECTOR, "header nav").text
    shot("lithuanian")
    button(d, "EN").click()
    wait.until(EC.text_to_be_present_in_element((By.TAG_NAME, "h1"), "Where Lithuanian"))
    assert d.find_element(By.TAG_NAME, "html").get_attribute("lang") == "en"
    shot("english_again")


# ---------------------------------------------------------- responsive ------
@pytest.mark.responsive
def test_tc18_phone_width_has_no_horizontal_scroll(driver, open_page, wait, shot):
    driver.set_window_size(390, 844)
    d = open_page("/")
    wait.until(EC.visibility_of_element_located((By.TAG_NAME, "h1")))
    overflow = d.execute_script(
        "return document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert overflow <= 1, f"page is {overflow}px wider than the screen"
    assert d.find_element(By.TAG_NAME, "h1").is_displayed()
    shot("phone_home")
    open_page("/events")
    wait_for_events(wait)
    overflow = d.execute_script(
        "return document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert overflow <= 1, f"events page is {overflow}px wider than the screen"
    shot("phone_events")


# --------------------------------------------------------------- wording ----
@pytest.mark.events
def test_tc19_event_counter_uses_singular_for_one(open_page, wait, shot):
    """With exactly one result the counter should read '1 event', not '1 events'."""
    d = open_page("/events")
    wait_for_events(wait, minimum=1)
    d.find_element(By.CSS_SELECTOR, "input[placeholder^='Search events']").send_keys(first_event_title(d))
    wait.until(lambda drv: event_count(drv) == 1)
    counter = d.execute_script("""
        return [...document.querySelectorAll('main *')]
            .find(e => e.children.length === 0 && /^\\d+ events?$/i.test(e.textContent.trim()))
            .textContent.trim();""")
    shot("one_result_counter")
    assert counter == "1 event", f"counter shows '{counter}'"
