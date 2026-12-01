// Executed by chrome-devtools-axi run. The runner supplies page and webOrigin.
const lists = [
  {
    route: "/owner/reservations",
    populated: ["Fixture Guest", "Fixture River King", "Mar 7, 2026", "$387", "Confirmed"],
    missing: ["Guest " + "00000000-0000-4000-8000-000000000001", "Room #12", "Mar 7, 2026", "Awaiting Payment"],
    empty: "No bookings found",
    failed: "Could not load bookings.",
  },
  {
    route: "/admin/hotels",
    populated: ["Fixture Garden Hotel", "12 Fixture Street", "WiFi"],
    missing: ["Fixture Garden Hotel", "12 Fixture Street"],
    empty: "No pending hotel approvals",
    failed: "Could not load hotel approvals.",
  },
  {
    route: "/admin/users",
    populated: ["Fixture Admin", "admin@example.test", "Feb 20, 2026"],
    missing: ["Unnamed user", "admin@example.test", "Feb 20, 2026"],
    empty: "No users found",
    failed: "Could not load users.",
  },
  {
    route: "/admin/bookings",
    populated: ["Fixture Guest", "Fixture Harbor Hotel", "Mar 7", "$387", "Confirmed"],
    missing: ["Guest " + "00000000-0000-4000-8000-000000000001", "Room #12", "Mar 7", "Awaiting Payment"],
    empty: "No bookings found",
    failed: "Could not load bookings.",
  },
];

async function expectText(expected) {
  const deadline = Date.now() + 12000;
  do {
    const { text, overlay } = await page.eval(() => ({
      text: document.body.innerText,
      overlay: document.querySelector("nextjs-portal")?.shadowRoot
        ?.querySelector("[data-nextjs-dialog-body]")?.textContent,
    }));
    if (overlay) throw new Error(overlay);
    if (expected.every((line) => text.includes(line))) return;
    await page.wait(100);
  } while (Date.now() < deadline);

  throw new Error("Expected visible text: " + expected.join(", "));
}

await page.open(webOrigin + "/");
await page.eval('document.cookie = "stayease-role=admin; Path=/"');

const failures = [];
for (const list of lists) {
  for (const mode of modes) {
    try {
      await page.eval(`document.cookie = "list-fixture=${mode}; Path=/"`);
      await page.open(webOrigin + list.route);
      await expectText([list[mode]].flat());
      if (mode === "failed") {
        await page.eval('document.cookie = "list-fixture=populated; Path=/"');
        await page.click('[role="alert"] button');
        await expectText(list.populated);
      }
      console.log(`PASS ${list.route} ${mode}`);
    } catch (error) {
      failures.push(`${list.route} ${mode}: ${error.message}`);
    }
  }
}
if (failures.length) throw new Error(failures.join("\n"));
