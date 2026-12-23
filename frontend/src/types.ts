export interface BrokerConfig {
  id: string;
  name: string;
  showInSidebar?: boolean;
  url?: string; // Legacy support
  protocol: string;
  host: string;
  port: number;
  path: string;
  clientId: string;
  username?: string;
  password?: string;
  topics?: string[]; // Listed in Subscriptions even when unchecked.
  subscriptions?: string[];
  favoriteTopics?: string[];
}

export interface SavedHost {
  id: string;
  alias: string;
  host: string;
}

export interface SavedCredential {
  id: string;
  alias: string;
  username?: string;
  password?: string;
}

export interface SavedTopicTemplate {
  id: string;
  alias: string;
  topics: string[];
}
