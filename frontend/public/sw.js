// Shows reminders, also while no page of Quanta is open. It does nothing else: pages and files do not go through it.

self.addEventListener("push", (event) => {
  const { title, at, vaultId, path } = event.data?.json() ?? {};
  const body = at ? new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  event.waitUntil(
    self.registration.showNotification(title || "Quanta", {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      // The same reminder again takes the place of the first one.
      tag: at ? `${vaultId}/${at}/${title}` : "test",
      data: { vaultId, path },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { vaultId, path } = event.notification.data ?? {};
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const page = pages.find((p) => new URL(p.url).pathname === "/");
      if (page) {
        // Not allowed in every browser; the page can open the note all the same.
        await page.focus().catch(() => {});
        if (path) page.postMessage({ quanta: "open", vaultId, path });
        return;
      }
      await self.clients.openWindow(path ? `/?${new URLSearchParams({ vault: vaultId, note: path })}` : "/");
    })(),
  );
});
