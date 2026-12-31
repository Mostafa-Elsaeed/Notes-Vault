import { expect, it } from "vitest";
import { clockLabel, hasHalves, readClock, writeClock } from "./clock";

it("understands a time as people write it", () => {
  expect(["6:30pm", "6 PM", "18:30", "7", "12am", "12pm", "6:30:15 pm", "7a", "9 p.m."].map(readClock)).toEqual(["18:30", "18:00", "18:30", "07:00", "00:00", "12:00", "18:30:15", "07:00", "21:00"]);
  expect(["", "24:00", "13pm", "0am", "6:75", "soon", "7m", "6:5"].map(readClock)).toEqual(Array(8).fill(null));
});

it("writes it for a note, and for the eye", () => {
  expect(["00:05", "12:00", "18:30:15"].map(writeClock)).toEqual(["12:05am", "12:00pm", "6:30:15pm"]);
  expect([clockLabel("18:30", true), clockLabel("00:05", true), clockLabel("18:30", false)]).toEqual(["6:30 PM", "12:05 AM", "18:30"]);
  expect([hasHalves("en-US"), hasHalves("de-DE")]).toEqual([true, false]);
});
