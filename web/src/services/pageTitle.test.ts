import { describe, expect, test } from "bun:test";
import { pageTitle } from "./pageTitle";

describe("the tab's title", () => {
  test("is the screen's heading and then the installation's name", () => {
    expect(pageTitle("  Active\n sessions ", "Acme", "Home")).toBe("Active sessions · Acme");
    expect(pageTitle("Not found.", "", "Home")).toBe("Not found · LastHelp");
  });

  test("is the server's own on a screen with no heading to give", () => {
    expect(pageTitle("", "Acme", "Acme support")).toBe("Acme support");
  });
});
