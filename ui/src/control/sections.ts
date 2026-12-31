import type { Component } from 'svelte';
import type { IconName } from '$design/icons';
import About from './about/About.svelte';
import Appearance from './appearance/Appearance.svelte';
import Apps from './apps/Apps.svelte';
import DockSection from './dock/DockSection.svelte';
import Islands from './islands/Islands.svelte';
import Updates from './updates/Updates.svelte';

export interface Section {
  /** What Rust puts behind the `#`. */
  readonly id: string;
  readonly name: string;
  readonly icon: IconName;
  readonly page: Component;
}

export const sections: readonly Section[] = [
  { id: 'appearance', name: 'Appearance', icon: 'palette', page: Appearance },
  { id: 'dock', name: 'Dock', icon: 'dock', page: DockSection },
  { id: 'islands', name: 'Islands', icon: 'islands', page: Islands },
  { id: 'apps', name: 'Apps', icon: 'apps', page: Apps },
  { id: 'updates', name: 'Updates', icon: 'download', page: Updates },
  { id: 'about', name: 'About', icon: 'info', page: About },
];

export const sectionAt = (hash: string): Section => sections.find((section) => `#${section.id}` === hash) ?? sections[0]!;
