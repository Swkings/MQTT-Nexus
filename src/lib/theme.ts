/**
 * Theme types and utilities for MQTT Nexus
 */

export type ThemeMode = 'dark' | 'light';
export type ThemeOverlay = 'opaque' | 'transparent';

export interface ThemeConfig {
  mode: ThemeMode;
  overlay: ThemeOverlay;
}
