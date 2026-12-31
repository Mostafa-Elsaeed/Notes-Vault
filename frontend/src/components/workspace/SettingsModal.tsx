"use client";

// The window with all settings: a menu, a search over all pages, and the page itself. On a phone, the menu and the page are two screens.

import { ChevronLeft, ChevronRight, Puzzle, RotateCcw, Search, SECTION_ICONS, X } from "@/components/ui/appIcons";
import { Fragment, useEffect, useRef, useState } from "react";
import { isAllowed, isOn, useFeatures, useServerFeatures } from "@/lib/features";
import { useScreen } from "@/lib/screen";
import { AccountSettings } from "./AccountSettings";
import { AdminOverview, AdminServerSettings, AdminUsers } from "./AdminSettings";
import { AdminAiSettings, AiSettings } from "./Ai";
import { CalendarSettings } from "./CalendarSettings";
import { ConnectedAppsSettings } from "./ConnectedApps";
import { AppearanceSettings, EditorSettings, resetSettings, RESETS } from "./EditorSettings";
import { FolderSettings } from "./FolderSettings";
import { GitHubSettings } from "./GitHubSettings";
import { IconSettings } from "./IconSettings";
import { PeerSettings } from "./PeerSettings";
import { CommunityPluginSettings, PluginSettingTabView, usePluginHost } from "./plugins";
import { ReminderSettings } from "./Reminders";
import { type FoundSetting, findSettings } from "./settingsIndex";
import { ADMIN_SECTIONS, type Section, type SectionGroup, type SectionInfo, sectionGroups, SWITCH_OF } from "./settingsSections";
import { SharedNotesSettings } from "./Sharing";
import { ShortcutSettings } from "./ShortcutSettings";
import { SymbolGuide } from "./SymbolGuide";
import { HabitSettings, TaskSettings } from "./TaskSettings";
import { ToolSettings } from "./ToolSettings";
import { Modal } from "./ui";
import { VaultSettings } from "./VaultSettings";
import { AdminVoiceSettings } from "./Voice";
import { useWorkspace } from "./WorkspaceContext";

function SectionIcon({ of, size = 18 }: { of: Section; size?: number }) {
  // A plugin has none of its own.
  const Icon = Object.hasOwn(SECTION_ICONS, of) ? SECTION_ICONS[of as keyof typeof SECTION_ICONS] : Puzzle;
  return <Icon size={size} />;
}

function useGroups(): SectionGroup[] {
  const ws = useWorkspace();
  const features = useFeatures();
  const own = sectionGroups(useServerFeatures());
  // Plugins with options get their own section, as in Obsidian.
  const pluginHost = usePluginHost();
  const pluginSections: SectionInfo[] =
    pluginHost && isOn("plugins", features)
      ? [...pluginHost.app.plugins.settingTabs.values()].map((tab) => ({ id: `plugin:${tab.id}` as Section, label: tab.name })).sort((a, b) => a.label.localeCompare(b.label))
      : [];
  return [...own, { title: "Community plugins", items: pluginSections }, { title: "Server (admin)", items: ws.isAdmin ? ADMIN_SECTIONS : [] }].filter((g) => g.items.length > 0);
}

/** Goes to a setting on the page that was just opened. Some pages load first. */
function useWanted(section: Section) {
  const page = useRef<HTMLDivElement>(null);
  const [wanted, setWanted] = useState<{ name: string | null } | null>(null);
  useEffect(() => {
    page.current?.scrollTo({ top: 0 });
    if (!wanted?.name) return;
    let tries = 0;
    const timer = setInterval(() => {
      const name = [...(page.current?.querySelectorAll(".setting-item-name, h3") ?? [])].find((el) => el.textContent?.trim().startsWith(wanted.name!));
      if (name || ++tries > 20) clearInterval(timer);
      if (!name) return;
      const row = name.closest(".setting-item") ?? name;
      row.scrollIntoView({ block: "center" });
      const accent = getComputedStyle(row).getPropertyValue("--interactive-accent");
      row.animate([{ boxShadow: `inset 0 0 0 2px ${accent}` }, { boxShadow: `inset 0 0 0 2px ${accent}`, offset: 0.7 }, { boxShadow: "inset 0 0 0 2px transparent" }], 1800);
    }, 50);
    return () => clearInterval(timer);
  }, [section, wanted]);
  return { page, setWanted };
}

export function SettingsModal({ onClose, initial = "editor", vaultId }: { onClose: () => void; initial?: Section; vaultId?: string }) {
  const ws = useWorkspace();
  const [section, setSection] = useState<Section>(initial);
  const [query, setQuery] = useState("");
  const phone = useScreen() === "phone";
  // On phones, plain "open settings" starts at the list of sections; a link to a section opens it directly.
  const [listOpen, setListOpen] = useState(initial === "editor");
  const features = useFeatures();
  const allowed = useServerFeatures();
  const groups = useGroups();
  const { page, setWanted } = useWanted(section);
  const group = groups.find((g) => g.items.some((x) => x.id === section));
  const current = group?.items.find((x) => x.id === section);

  const go = (to: Section, name: string | null = null) => {
    setSection(to);
    setWanted({ name });
    setListOpen(false);
    setQuery("");
  };
  const found = findSettings(query, groups.flatMap((g) => g.items));
  const isSearching = query.trim() !== "";
  const isOff = (id: Section) => SWITCH_OF[id] !== undefined && !isOn(SWITCH_OF[id], features);
  const search = <SearchField value={query} onChange={setQuery} onEnter={() => found[0] && go(found[0].section.id, found[0].name)} />;
  const results = <Results found={found} onPick={go} />;

  const content = (
    <>
      {section === "editor" && <EditorSettings />}
      {section === "appearance" && <AppearanceSettings />}
      {section === "icons" && <IconSettings />}
      {section === "shortcuts" && <ShortcutSettings />}
      {section === "tools" && <ToolSettings />}
      {section === "files" && <FolderSettings />}
      {section === "tasks" && <TaskSettings />}
      {section === "habits" && <HabitSettings />}
      {section === "symbols" && <SymbolGuide />}
      {section === "reminders" && <ReminderSettings />}
      {section === "calendars" && <CalendarSettings />}
      {section === "vaults" && <VaultSettings initialVaultId={vaultId} />}
      {section === "plugins" && (
        <CommunityPluginSettings
          openTab={(id) => go(`plugin:${id}`)}
        />
      )}
      {section.startsWith("plugin:") && <PluginSettingTabView id={section.slice("plugin:".length)} />}
      {section === "github" && <GitHubSettings />}
      {section === "shares" && <SharedNotesSettings />}
      {section === "ai" && isAllowed("ai", allowed) && <AiSettings />}
      {section === "ai" && isAllowed("mcp", allowed) && <ConnectedAppsSettings />}
      {section === "account" && <AccountSettings />}
      {section === "admin-overview" && <AdminOverview />}
      {section === "admin-users" && <AdminUsers />}
      {section === "admin-settings" && <AdminServerSettings />}
      {section === "admin-ai" && <AdminAiSettings />}
      {section === "admin-voice" && <AdminVoiceSettings />}
      {section === "admin-servers" && <PeerSettings />}
    </>
  );

  const reset = RESETS[section] && !isSearching && (
    <button className="mod-icon-text settings-reset" onClick={() => resetSettings(RESETS[section]!)}>
      <RotateCcw size={16} /> Reset
    </button>
  );

  if (phone) {
    return (
      <Modal onClose={onClose} className="mod-settings mod-mobile-settings">
        <div className="mobile-settings">
          <div className="mobile-settings-header">
            {listOpen ? (
              <span className="mobile-settings-header-side" />
            ) : (
              <button className="clickable-icon mobile-settings-header-side" aria-label="All settings" onClick={() => setListOpen(true)}>
                <ChevronLeft size={22} />
              </button>
            )}
            <div className="mobile-settings-title">{listOpen ? "Settings" : current?.label}</div>
            <button className="clickable-icon mobile-settings-header-side" aria-label="Close settings" onClick={onClose}>
              <X size={22} />
            </button>
          </div>
          <div className="mobile-settings-body" data-scroll="y" ref={page}>
            {listOpen && search}
            {listOpen && isSearching && results}
            {listOpen &&
              !isSearching &&
              groups.map(({ title, items }) => (
                <div key={title} className="mobile-settings-group">
                  <div className="mobile-settings-group-title">{title}</div>
                  <div className="mobile-settings-list">
                    {items.map((x) => (
                      <Row key={x.id} of={x.id} label={x.label} note={isOff(x.id) ? "Off" : undefined} onClick={() => go(x.id)} />
                    ))}
                  </div>
                </div>
              ))}
            {!listOpen && content}
            {!listOpen && reset}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} className="mod-settings">
      <div className="vertical-tabs-container">
        <div className="vertical-tab-header">
          {search}
          <nav aria-label="Settings">
            {groups.map(({ title, items }) => (
              <Fragment key={title}>
                <div className="vertical-tab-header-group-title">{title}</div>
                {items.map((x) => {
                  const isHere = section === x.id && !isSearching;
                  return (
                    <button key={x.id} className={`task-place vertical-tab-nav-item${isHere ? " is-active" : ""}`} aria-current={isHere || undefined} onClick={() => go(x.id)}>
                      <SectionIcon of={x.id} size={16} />
                      <span className="task-place-name">{x.label}</span>
                      {isOff(x.id) && <span className="settings-off">Off</span>}
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </nav>
          <button className="settings-who" title="Account" onClick={() => go("account")}>
            <span className="sidebar-account-avatar" aria-hidden="true">
              {ws.email[0]?.toUpperCase()}
            </span>
            <span>
              <b dir="auto">{ws.vault.name}</b>
              <small>{ws.email}</small>
            </span>
          </button>
        </div>
        <div className="settings-page">
          <header>
            <div>
              <span>{isSearching ? "Search" : group?.title}</span>
              <h2>{isSearching ? `Results for "${query.trim()}"` : current?.label}</h2>
            </div>
            {reset}
            <button className="clickable-icon" aria-label="Close settings" onClick={onClose}>
              <X size={20} />
            </button>
          </header>
          <div className="vertical-tab-content" data-scroll="y" ref={page}>
            {isSearching ? results : content}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function SearchField({ value, onChange, onEnter }: { value: string; onChange: (value: string) => void; onEnter: () => void }) {
  return (
    <label className="settings-search">
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        aria-label="Search settings"
        placeholder="Search settings…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter();
          if (e.key === "Escape" && value) onChange("");
        }}
      />
    </label>
  );
}

function Results({ found, onPick }: { found: FoundSetting[]; onPick: (section: Section, name: string | null) => void }) {
  if (!found.length)
    return (
      <p className="tasks-empty">
        <Search size={24} />
        No setting has this name. Try &quot;theme&quot;, &quot;reminders&quot; or &quot;lock&quot;.
      </p>
    );
  return (
    <div className="mobile-settings-list">
      {found.map(({ section, name }) => (
        <Row key={`${section.id} ${name}`} of={section.id} label={name ?? section.label} note={name ? section.label : undefined} onClick={() => onPick(section.id, name)} />
      ))}
    </div>
  );
}

function Row({ of, label, note, onClick }: { of: Section; label: string; note?: string; onClick: () => void }) {
  return (
    <button className="mobile-settings-row" onClick={onClick}>
      <span className="mobile-settings-icon">
        <SectionIcon of={of} />
      </span>
      <span className="mobile-settings-label">{label}</span>
      {note && <span className="settings-off">{note}</span>}
      <ChevronRight size={18} className="mobile-settings-chevron" />
    </button>
  );
}
