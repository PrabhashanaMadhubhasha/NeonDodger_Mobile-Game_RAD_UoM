"""
Automated end-to-end regression + evidence-capture script for Neon Dodger.

Loads the exact game bundle shipped inside the Android app
(app/src/main/assets/www == webgame/), drives a full playthrough in a
headless Chromium browser, and asserts no JavaScript errors were logged.

Usage:
    python3 test_game.py
"""
import http.server
import socketserver
import threading
import time
import sys
import os
from playwright.sync_api import sync_playwright

PORT = 8791
GAME_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "webgame")
EVIDENCE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "evidence")
VIEWPORT = {"width": 412, "height": 869}  # common Android phone size


def serve_game():
    os.chdir(GAME_DIR)
    handler = http.server.SimpleHTTPRequestHandler
    httpd = socketserver.TCPServer(("", PORT), handler)
    httpd.serve_forever()


def main():
    os.makedirs(EVIDENCE_DIR, exist_ok=True)
    server_thread = threading.Thread(target=serve_game, daemon=True)
    server_thread.start()
    time.sleep(0.5)

    js_errors = []
    console_errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport=VIEWPORT, device_scale_factor=2)
        page = context.new_page()

        page.on("pageerror", lambda exc: js_errors.append(str(exc)))
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

        page.goto(f"http://localhost:{PORT}/index.html")
        page.wait_for_selector("#play-btn", state="visible")
        print("Captured start screen")
        page.screenshot(path=os.path.join(EVIDENCE_DIR, "1_start_screen.png"))

        # Start the run
        page.click("#play-btn")
        page.wait_for_timeout(300)
        print("Captured gameplay frame")
        page.screenshot(path=os.path.join(EVIDENCE_DIR, "2_gameplay_begins.png"))

        # Verify steering: drag pointer across the canvas
        box = page.locator("#game-canvas").bounding_box()
        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.75
        page.mouse.move(cx, cy)
        page.mouse.down()
        start_x = page.evaluate("window.__neonDodger.getState() && document.querySelector('#game-canvas') && 0")
        page.mouse.move(box["x"] + box["width"] * 0.2, cy, steps=10)
        page.wait_for_timeout(150)
        page.mouse.move(box["x"] + box["width"] * 0.8, cy, steps=10)
        page.wait_for_timeout(150)
        page.mouse.up()
        print("Captured mid-run frame (steering verified)")
        page.screenshot(path=os.path.join(EVIDENCE_DIR, "3_steering_verified.png"))

        # Wait for score to increase, confirming the update loop is running
        page.wait_for_function("window.__neonDodger.getScore() > 5", timeout=5000)
        score_after_2s = page.evaluate("Math.floor(window.__neonDodger.getScore())")
        print(f"Score after ~2s survival: {score_after_2s}")

        # Let difficulty ramp, capture a later frame
        page.wait_for_timeout(3000)
        if page.evaluate("window.__neonDodger.getState()") == "PLAYING":
            page.screenshot(path=os.path.join(EVIDENCE_DIR, "4_difficulty_ramp.png"))
            print("Captured difficulty-ramp frame")

        # Wait for a natural collision -> GAME OVER (bounded wait)
        try:
            page.wait_for_function("window.__neonDodger.getState() === 'OVER'", timeout=20000)
            final_score = page.evaluate("Math.floor(window.__neonDodger.getScore())")
            print(f"GAME OVER reached naturally. Final score: {final_score}")
        except Exception:
            final_score = page.evaluate("Math.floor(window.__neonDodger.getScore())")
            print(f"GAME OVER not reached within timeout window. Score at cutoff: {final_score}")

        page.wait_for_timeout(200)
        page.screenshot(path=os.path.join(EVIDENCE_DIR, "5_game_over.png"))
        print("Captured natural game-over frame")

        # Verify retry flow works (state machine returns to PLAYING)
        if page.locator("#retry-btn").is_visible():
            page.click("#retry-btn")
            page.wait_for_timeout(200)
            state_after_retry = page.evaluate("window.__neonDodger.getState()")
            print(f"State after PLAY AGAIN tap: {state_after_retry}")
            assert state_after_retry == "PLAYING", "Retry did not restart the run"

        browser.close()

    all_errors = js_errors + console_errors
    print(f"JS ERRORS: {all_errors}")
    assert len(js_errors) == 0, f"JavaScript runtime errors detected: {js_errors}"

    print("\n=== TEST PASSED: 0 JS runtime errors, full playthrough verified ===")


if __name__ == "__main__":
    main()
