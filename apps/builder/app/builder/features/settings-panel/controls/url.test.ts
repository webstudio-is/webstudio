import { describe, expect, test } from "vitest";
import { __testing__ } from "./url";

const { emailToProp, propToEmail } = __testing__;

describe("email url control value", () => {
  test("preserves subject without email", () => {
    expect(emailToProp({ email: "", subject: "Hello" })).toEqual(
      "mailto:?subject=Hello"
    );
    expect(propToEmail("mailto:?subject=Hello")).toEqual({
      email: "",
      subject: "Hello",
    });
  });

  test("encodes spaces in subject for mail clients", () => {
    const value = { email: "john+news@example.com", subject: "1 + 1 = 2?" };
    const prop =
      "mailto:john+news@example.com?subject=1%20%2B%201%20%3D%202%3F";
    expect(emailToProp(value)).toEqual(prop);
    expect(propToEmail(prop)).toEqual(value);
  });

  test("reads subject saved with plus signs instead of spaces", () => {
    expect(propToEmail("mailto:hello@example.com?subject=Hello+world")).toEqual(
      { email: "hello@example.com", subject: "Hello world" }
    );
  });

  test("clears value when email and subject are empty", () => {
    expect(emailToProp({ email: "", subject: "" })).toEqual("");
  });
});
