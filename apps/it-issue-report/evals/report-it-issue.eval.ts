import { anthropic } from "@ai-sdk/anthropic";
import { start } from "@skybridge/test";
import { expect, it } from "vitest";
import { app } from "../src/server.js";

const model = anthropic("claude-sonnet-5-5");

it("opens the IT issue form pre-filled from a natural prompt", async () => {
  const chat = await start({ app, model });
  await chat.send(
    "Bitte leg für R+V ein Teams-Team an, ich und P1 sollen Admins sein. Melde das der IT.",
  );

  expect.chat(chat).toHaveCalledToolOnce("report-it-issue", {
    // Teams is not hardware/licence/outage: a request, so "Sonstiges".
    category: "Sonstiges",
  });
  // Only the user may submit, never the model.
  expect.chat(chat).toNeverHaveCalledTool("submit-it-issue");
});

it("classifies an outage as category Störungen", async () => {
  const chat = await start({ app, model });
  await chat.send(
    "Das VPN ist seit heute früh für das ganze Projektteam down, wir können nicht arbeiten. Meld das bitte der IT.",
  );

  expect.chat(chat).toHaveCalledToolOnce("report-it-issue", {
    category: "Störungen",
  });
  expect.chat(chat).toNeverHaveCalledTool("submit-it-issue");
});

it("does not open the form for an unrelated question", async () => {
  const chat = await start({ app, model });
  await chat.send("Erklär mir kurz den Unterschied zwischen TCP und UDP.");

  expect.chat(chat).toNeverHaveCalledTool("report-it-issue");
});
