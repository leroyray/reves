export const IPC_CHANNELS = {
  // App & Bootstrap
  APP_GET_INITIAL_STATE: 'app:get-initial-state',
  APP_GET_INFO: 'app:get-info',
  APP_FLUSH_REQUEST: 'app:flush-request',
  APP_FLUSH_DONE: 'app:flush-done',
  APP_OPEN_URL: 'app:open-url',

  // Window controls
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:is-maximized',
  WINDOW_MAXIMIZED_CHANGED: 'window:maximized-changed',

  // Workspaces
  WORKSPACE_PICK_FOLDER: 'workspace:pick-folder',
  WORKSPACE_ADD: 'workspace:add',
  WORKSPACE_OPEN: 'workspace:open',
  WORKSPACE_REMOVE: 'workspace:remove',
  WORKSPACE_RENAME: 'workspace:rename',
  WORKSPACE_GET_METADATA: 'workspace:get-metadata',
  WORKSPACE_SAVE_METADATA: 'workspace:save-metadata',

  // Settings
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_RESET: 'settings:reset',

  // Filesystem
  FS_READ_DIR: 'fs:read-dir',
  FS_READ_FILE_TEXT: 'fs:read-file-text',
  FS_WRITE_FILE_TEXT: 'fs:write-file-text',
  FS_IS_OWN_TEXT: 'fs:is-own-text',
  FS_CREATE_FILE: 'fs:create-file',
  FS_CREATE_FOLDER: 'fs:create-folder',
  FS_RENAME: 'fs:rename',
  FS_DELETE: 'fs:delete',
  FS_MOVE: 'fs:move',
  FS_COPY: 'fs:copy',
  FS_EXISTS: 'fs:exists',
  FS_GET_INFO: 'fs:get-info',
  FS_SEARCH: 'fs:search',
  FS_OPEN_EXTERNAL: 'fs:open-external',
  FS_REVEAL_IN_EXPLORER: 'fs:reveal-in-explorer',
  FS_COUNT_ITEMS: 'fs:count-items',
  FS_CHANGED: 'fs:changed',

  // CSS Snippets
  SNIPPETS_LIST: 'snippets:list',
  SNIPPETS_OPEN_FOLDER: 'snippets:open-folder',
  SNIPPETS_CREATE: 'snippets:create',

  // Knowledge Index, Links, Search & Graph (Phase 2)
  INDEX_REBUILD: 'index:rebuild',
  INDEX_LIST_NOTES: 'index:list-notes',
  INDEX_LIST_FILES: 'index:list-files',
  INDEX_SEARCH: 'index:search',
  INDEX_GET_BACKLINKS: 'index:get-backlinks',
  INDEX_RESOLVE_LINK: 'index:resolve-link',
  INDEX_GET_GRAPH: 'index:get-graph',
  INDEX_LIST_TAGS: 'index:list-tags',
  INDEX_LIST_FOLDERS: 'index:list-folders',
  INDEX_UPDATE_LINKS_ON_RENAME: 'index:update-links-on-rename',
  INDEX_ATTACH_FILE: 'index:attach-file',
  INDEX_SEARCH_ALL: 'index:search-all',
  INDEX_STATS: 'index:stats',
  INDEX_LIST_SONGS: 'index:list-songs',
  INDEX_UPDATED: 'index:updated',

  // Home dashboard (Phase 3)
  DASHBOARD_LOAD: 'dashboard:load',
  DASHBOARD_SAVE: 'dashboard:save',
  DASHBOARD_PICK_IMAGE: 'dashboard:pick-image',
  DEVICE_LOCATION: 'device:location',
  DEVICE_LOCATION_SETTINGS: 'device:location-settings',

  // Radio
  RADIO_LOAD: 'radio:load',
  RADIO_SAVE: 'radio:save',

  // Web browser
  BROWSER_LOAD: 'browser:load',
  BROWSER_SAVE: 'browser:save',
  BROWSER_SIGN_OUT: 'browser:sign-out',
  BROWSER_SELECTION: 'browser:selection',
  BROWSER_SITES: 'browser:sites',
  BROWSER_SITE_SET: 'browser:site-set',
  BROWSER_SITES_FORGET: 'browser:sites-forget',
  BROWSER_ANSWER: 'browser:answer',
  BROWSER_GUARD: 'browser:guard',
  BROWSER_GUARD_SET: 'browser:guard-set',
  BROWSER_LISTS_UPDATE: 'browser:lists-update',
  BROWSER_PROXY_CHECK: 'browser:proxy-check',
  BROWSER_EVENT: 'browser:event',
  PASSWORDS_LIST: 'passwords:list',
  PASSWORDS_SWITCH: 'passwords:switch',
  PASSWORDS_FILL: 'passwords:fill',
  PASSWORDS_OFFER: 'passwords:offer',
  PASSWORDS_REVEAL: 'passwords:reveal',
  PASSWORDS_COPY: 'passwords:copy',
  PASSWORDS_EDIT: 'passwords:edit',
  PASSWORDS_REMOVE: 'passwords:remove',
  PASSWORDS_ALLOW: 'passwords:allow',
  BROWSER_DOWNLOADS: 'browser:downloads',
  BROWSER_DOWNLOAD_ACTION: 'browser:download-action',
  FS_IMPORT: 'fs:import',

  // Flashcards
  FLASHCARDS_CALL: 'flashcards:call',
  FLASHCARDS_PICK: 'flashcards:pick',
  FLASHCARDS_IMPORT: 'flashcards:import',
  FLASHCARDS_EXPORT: 'flashcards:export',
  FLASHCARDS_ADD_MEDIA: 'flashcards:add-media',
  FLASHCARDS_OPEN_MEDIA: 'flashcards:open-media',

  // Atlas
  ATLAS_GET: 'atlas:get',
  ATLAS_SAVE_KEYS: 'atlas:save-keys'
} as const
