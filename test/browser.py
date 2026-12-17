"""Run against the local Wrangler simulator with Python Playwright and Chromium."""
import os
import secrets
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium")
    payloads=[]
    ids = ["test" + secrets.token_hex(4) for _ in range(2)]
    pages = []
    codes = []
    password = secrets.token_hex(12)
    for i, name in enumerate(ids):
        p = browser.new_page(viewport=({"width": 390, "height": 844} if i else {"width": 1366, "height": 850}))
        pages.append(p)
        p.set_default_timeout(7000)
        p.on("pageerror", lambda e: print(e.stack))
        p.on("console", lambda m: print(m.text[:250]) if m.type=="error" else None)
        p.on("response", lambda r: print(r.status, r.text()[:100]) if r.status>=400 else None)
        p.on("request",lambda r: payloads.append(r.post_data) if r.method=="POST" else None)
        p.goto(os.environ.get("DBATSF_TEST_ORIGIN","http://localhost:8787"))
        p.screenshot(path=f"../dbatsf-{i}.png")
        p.fill("#id", name)
        p.fill("#pass", password)
        p.click("#submit")
        try:
            p.get_by_text("Synced",exact=True).wait_for(state="attached")
        except Exception:
            print(p.locator("body").inner_text())
            raise
        p.click("#me")
        codes.append(p.locator("code").inner_text())
        p.click("#close")
    a,b=pages
    for i,p in enumerate(pages):
        p.click("#add")
        p.fill('[aria-label="Contact ID"]',ids[1-i])
        p.get_by_text("Find contact").click()
        if p.locator("dialog").is_visible() and p.locator('[aria-label="Fingerprint"]').count()==0:
            p.wait_for_timeout(300)
        if not p.locator("dialog").is_visible():
            p.get_by_text("Verify & approve").click()
        p.fill('[aria-label="Fingerprint"]', codes[1-i])
        p.get_by_text("Approve contact").click()
        p.locator("dialog").wait_for(state="hidden")
        p.wait_for_timeout(500)
    for page,key,label in [(b,"Send read receipts","Send read receipts saved"),(a,"DM encryption","DM encryption saved")]:
        page.click("#back") if page==b else None
        page.click("#settings")
        page.select_option(f'[aria-label="{key}"]',"on")
        page.get_by_text(label,exact=True).wait_for()
        page.click("#close")
    b.click("#contacts button")
    a.click("#status")
    a.fill("#message", "private browser test")
    a.click("#compose button")
    a.locator(".mine").wait_for()
    b.bring_to_front()
    b.click("#status")
    b.locator(".bubble").wait_for()
    assert "private browser test" in b.locator(".bubble").inner_text()
    assert "private browser test" not in b.evaluate("JSON.stringify(localStorage)")
    b.wait_for_timeout(3500)
    a.bring_to_front()
    a.click("#status")
    a.locator(".mine small",has_text="Read").wait_for()
    a.click("#logout")
    a.click("#unlock")
    a.fill("#id", ids[0])
    a.fill("#pass", password)
    a.click("#submit")
    a.get_by_text("Synced",exact=True).wait_for(state="attached")
    a.locator("#contacts button").click()
    a.locator(".mine").wait_for()
    print("PASS: registration, verification, delivery, encrypted local history, lock/unlock")

    a.click("#settings")
    a.get_by_text("No unexpected scripts observed").wait_for()
    a.select_option("[aria-label='Auto-lock']","5")
    a.get_by_text("Auto-lock saved").wait_for()
    a.evaluate("""()=>{const el=document.createElement('script');el.type='application/json';document.body.append(el);el.remove()}""")
    a.get_by_text("Run checks again").click()
    a.get_by_text("Unexpected script element").wait_for()
    a.click("#close")
    a.click("#global")
    a.get_by_text("Set up room key").click()
    a.get_by_text("Generate key").click()
    secret=a.locator('[aria-label="Room key"]').input_value()
    a.get_by_text("Save room key").click()
    a.get_by_text("Start the conversation").wait_for()
    a.fill("#post","<em>public test</em>")
    a.click("#publish button")
    a.get_by_text("Post to Global Chat").click()
    a.locator(".public-post").wait_for()
    assert a.locator(".public-post em").count()==0
    b.click("#back")
    b.click("#global")
    b.get_by_text("Set up room key").click()
    b.fill('[aria-label="Room key"]',secret)
    b.get_by_text("Save room key").click()
    b.locator(".public-post").wait_for()
    assert "private browser test" not in b.inner_text("#messages")
    b.get_by_text("Block / report").click()
    b.get_by_text("Block contact").click()
    b.locator(".public-post").wait_for(state="hidden")
    a.get_by_text("Remove",exact=True).click()
    a.get_by_text("Remove post",exact=True).click()
    a.locator(".public-post").wait_for(state="hidden")
    print("PASS: encrypted read receipt, room key exchange, visibility, escaping, blocking, removal and script checks")
    for value in [secret,"<em>public test</em>","private browser test",password]:
        assert all(value not in payload for payload in payloads)
    print("PASS: keys, passwords and DM / room plaintext absent from request bodies")
    browser.close()
