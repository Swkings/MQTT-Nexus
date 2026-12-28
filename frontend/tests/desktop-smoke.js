(async () => {
  const { Events, Window } = await import('/wails/runtime.js');
  const get = selector => document.querySelector(selector);
  async function waitFor(selector, text = '') {
    for (let attempt = 0; attempt < 160; attempt++) {
      const element = [...document.querySelectorAll(selector)].find(el =>
        (el instanceof HTMLTextAreaElement ? el.value : el.textContent).includes(text));
      if (element) return element;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw new Error('Missing ' + selector + ' ' + text + ' in ' + document.body.innerText.slice(0, 600));
  }
  async function click(selector, text) {
    (await waitFor(selector, text)).click();
  }
  async function input(selector, text) {
    const field = await waitFor(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  async function checkSavedBrokerPicker() {
    const trigger = '[role="combobox"][aria-label="Saved broker"]';
    const options = '[role="listbox"][aria-label="Saved brokers"]';
    await click(trigger);
    const list = await waitFor(options);
    if (getComputedStyle(list).backgroundColor !== getComputedStyle(document.body).backgroundColor) {
      throw new Error('Saved broker list does not match the active theme');
    }
    await waitFor(options + ' [aria-selected="true"]', 'Loopback');
    await click(options + ' [role="option"]', 'Topic test');
    const picker = await waitFor(trigger + '[aria-expanded="false"]', 'Topic test');
    const press = key => picker.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    picker.click();
    await waitFor(options + ' [aria-selected="true"]', 'Topic test');
    const loopback = await waitFor(options + ' [aria-selected="false"]', 'Loopback');
    press('ArrowUp');
    await waitFor(trigger + '[aria-activedescendant="' + loopback.id + '"]');
    press('Enter');
    await waitFor(trigger + '[aria-expanded="false"]', 'Loopback');
  }
  async function checkStorageSettings() {
    await click('[aria-label="Message storage"]');
    await waitFor('dialog [aria-label="Copy storage path"]');
    await waitFor('dialog [name="minMessages"]');
    const cleanup = 'dialog input[role="switch"]';
    const days = 'dialog [name="retentionDays"]';
    await input(days + ':enabled', '14');
    await click(cleanup + ':checked');
    await waitFor(days + ':disabled');
    await click(cleanup + ':not(:checked)');
    if ((await waitFor(days + ':enabled')).value !== '14') throw new Error('Toggling cleanup lost the retention period');
    await click('dialog [aria-label="Close"]');
  }
  async function checkWindowHeader() {
    const bar = await waitFor('.nx-titlebar');
    const drag = element => getComputedStyle(element).getPropertyValue('--wails-draggable').trim();
    if (bar.textContent.includes('MQTT Nexus') || drag(bar) !== 'drag' || drag(bar.querySelector('button')) !== 'no-drag') {
      throw new Error('Invalid window header or drag regions');
    }
    if (navigator.platform.startsWith('Mac')) return;
    await waitFor('[aria-label="Minimise window"]');
    await waitFor('[aria-label="Close window"]');
    await click('[aria-label="Maximise window"]');
    await waitFor('[aria-label="Restore window"]');
    if (!await Window.IsMaximised()) throw new Error('Window did not maximise');
    bar.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await waitFor('[aria-label="Maximise window"]');
    if (await Window.IsMaximised()) throw new Error('Window did not restore');
  }
  function checkRows(expected) {
    const rows = [...document.querySelectorAll('#broker-topic-list code')].map(row => row.textContent);
    if (JSON.stringify(rows) !== JSON.stringify(expected)) throw new Error('Unexpected broker topics ' + JSON.stringify(rows));
  }
  async function pick(name, search = '') {
    await waitFor('dialog:has(#library-alias)');
    if (search) {
      await input('[aria-label="Search saved topics"]', search);
      await waitFor('dialog:has(#library-alias):not(:has([aria-label="Use Twin"]))');
    }
    await click('dialog [aria-label="Use ' + name + '"]:enabled');
    await waitFor('body:not(:has(#library-alias))');
  }
  async function checkBrokerTopics() {
    await click('#brokers [aria-label="Add broker"]');
    await input('dialog input[name="name"]', 'Topic test');
    await click('dialog [aria-label="Topics"]');
    await pick('/mqtt_backend/#');
    checkRows(['/mqtt_backend/#']);
    await waitFor('#broker-topic-list [aria-label="Subscribe to /mqtt_backend/# on connect"]:not(:checked)');
    await click('dialog [aria-label="Topics"]');
    await pick('other/# from Narrow');
    await click('dialog [aria-label="Topics"]');
    await pick('Narrow');
    checkRows(['/mqtt_backend/#', 'other/#', '/nexus/+']);
    await click('[aria-label="Remove other/# from broker"]');
    await click('#broker-topic-list [aria-label="Subscribe to /nexus/+ on connect"]');
    await click('dialog button[type="submit"]', 'Add Broker');
    await click('#brokers [aria-label="Edit Topic test"]');
    checkRows(['/mqtt_backend/#', '/nexus/+']);
    await waitFor('#broker-topic-list [aria-label="Subscribe to /nexus/+ on connect"]:checked');
    await waitFor('#broker-topic-list [aria-label="Subscribe to /mqtt_backend/# on connect"]:not(:checked)');
    await click('dialog button', 'Edit as text');
    const current = await waitFor('#broker-topics', '/mqtt_backend/#\n/nexus/+');
    if (current.value !== '/mqtt_backend/#\n/nexus/+') throw new Error('Incorrect broker topics');
    await click('dialog [aria-label="Topics"]');
    await click('dialog details summary', 'Save topics to library');
    await input('#library-topics', '/nexus/initial\nquick/+\n/#');
    await input('#library-alias', 'Quick');
    await click('dialog:has(#library-alias) button[type="submit"]:enabled', 'Save and add');
    await waitFor('body:not(:has(#library-alias)) #broker-topic-list');
    checkRows(['/mqtt_backend/#', '/nexus/+', '/nexus/initial', 'quick/+', '/#']);
    await click('dialog [aria-label="Close"]');
    await click('#brokers [aria-label="Edit Loopback"]');
    await click('dialog [aria-label="Topics"]');
    await pick('Quick', 'QUICK/+');
    checkRows(['/#', '#', '/nexus/initial', 'quick/+']);
    await click('dialog [aria-label="Close"]');
  }
  async function unchecked(topic) {
    const selector = '#subscription-controls [aria-label="Subscribe to ' + topic + '"][aria-pressed="false"]:enabled';
    await waitFor(selector);
    if (document.querySelectorAll(selector).length !== 1) throw new Error('Duplicate ' + topic);
  }
  async function checkSelectedTopics() {
    for (const topic of ['/nexus/initial', '/nexus/+', '/mqtt_backend/#']) {
      await waitFor('[aria-label="Unsubscribe from ' + topic + '"]');
    }
    for (const topic of ['/#', '#', 'quick/+', 'other/#']) await unchecked(topic);
  }
  async function resize(divider, key) {
    divider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await new Promise(requestAnimationFrame);
  }
  async function checkPaneWidths() {
    for (const [selector, label] of [['#brokers', 'brokers'], ['#topics', 'topic tree']]) {
      const pane = await waitFor(selector);
      const drawer = pane.hidden;
      const toggle = 'button[aria-controls="' + pane.id + '"]';
      if (drawer) await click(toggle);
      const divider = await waitFor('[role="separator"][aria-orientation="vertical"][aria-label="Resize ' + label + '"]');
      const width = () => pane.getBoundingClientRect().width;
      const original = width();
      await resize(divider, 'Home');
      const minimum = width();
      await resize(divider, 'ArrowRight');
      if (width() <= minimum || Math.abs(width() - Number(divider.getAttribute('aria-valuenow'))) > 1) {
        throw new Error('Could not widen ' + label);
      }
      await resize(divider, 'ArrowLeft');
      if (width() !== minimum) throw new Error('Could not narrow ' + label);
      divider.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await new Promise(requestAnimationFrame);
      if (width() !== original) throw new Error('Could not reset ' + label + ' width');
      if (drawer) await click(toggle);
    }
  }
  async function checkSubscriptionPanel() {
    const panel = await waitFor('[aria-label="Subscriptions"]');
    const divider = await waitFor('[role="separator"][aria-label="Resize subscriptions"]');
    const height = () => panel.getBoundingClientRect().height;
    await resize(divider, 'End');
    const max = height();
    if (max > innerHeight / 2 || max < get('#brokers').clientHeight / 2 - 1) {
      throw new Error('Invalid subscriptions height limit ' + max);
    }
    await resize(divider, 'ArrowDown');
    const adjusted = height();
    if (adjusted >= max) throw new Error('Subscriptions did not shrink');
    await input('[aria-label="Topic filter"]', '/draft/+');
    await click('[aria-label="Collapse subscriptions"]');
    await waitFor('[aria-label="Expand subscriptions"]');
    if (height() >= adjusted || get('#subscription-controls').clientHeight) throw new Error('Panel did not collapse');
    await click('[aria-label="Expand subscriptions"]');
    await waitFor('[aria-label="Collapse subscriptions"]');
    if (height() !== adjusted || get('[aria-label="Topic filter"]').value !== '/draft/+') {
      throw new Error('Panel lost its height or draft');
    }
  }
  async function checkConnectionControls() {
    const row = '#brokers li[data-connection="connected"]';
    const fallback = '.nx-titlebar [data-connection="connected"]';
    const toggle = 'button[aria-controls="brokers"]';
    await waitFor(row + ' [aria-current="true"]', 'Loopback');
    await waitFor(row + ' [role="status"]', 'Connected');
    await waitFor(row + ' [aria-label="Disconnect"]:enabled');
    await waitFor('.nx-titlebar:not(:has([data-connection]))');
    await click(toggle);
    await waitFor(fallback + ' [role="status"]', 'Loopback');
    await waitFor(fallback + ' [aria-label="Disconnect"]:enabled');
    await click(toggle);
    await waitFor('.nx-titlebar:not(:has([data-connection]))');
    await input('#brokers [aria-label="Search brokers"]', 'no-such-broker');
    await waitFor(fallback + ' [aria-label="Disconnect"]:enabled');
    await click('#brokers [aria-label="Clear search"]');
    await waitFor(row + ' [aria-label="Disconnect"]:enabled');
    await waitFor('.nx-titlebar:not(:has([data-connection]))');
  }
  async function checkBrokerManager() {
    const search = '#broker-manager input[type="search"]';
    const toggle = 'input[type="checkbox"][aria-label="Show Loopback in sidebar"]';
    const disconnect = '[aria-label="Disconnect Loopback"]';
    await waitFor('#brokers ' + disconnect);
    for (const [query, show] of [['127.0.0.1', false], ['Loopback', true]]) {
      await click('nav [aria-label="Brokers"]');
      await waitFor('#broker-manager ' + toggle);
      await input(search, 'no-such-broker');
      await waitFor(`#broker-manager:not(:has(${toggle}))`);
      await input(search, query);
      await click('#broker-manager ' + toggle + (show ? ':not(:checked)' : ':checked'));
      await waitFor(show ? '#brokers ' + disconnect : `#brokers:not(:has(${disconnect}))`);
      await waitFor((show ? '#brokers' : '.nx-titlebar') + ' [aria-label="Disconnect"]:enabled');
      if (show) {
        await click('#broker-manager [aria-label="Broker configuration"]');
        const editor = '#broker-configuration textarea[aria-label="Brokers JSON"]';
        const save = '#broker-configuration [aria-label="Save changes"]';
        const brokers = JSON.parse((await waitFor(editor, 'Loopback')).value);
        await input(editor, '[');
        await waitFor('#broker-configuration [role="alert"]');
        await waitFor(save + ':disabled');
        await click('#broker-configuration [aria-label="Go to JSON error"]');
        if (document.activeElement !== get(editor) || get(editor).selectionStart !== 1) throw new Error('JSON error jump failed');
        const longLine = JSON.stringify(brokers) + ' '.repeat(500);
        await input(editor, longLine + '?');
        await waitFor('#broker-configuration [role="alert"]', `column ${longLine.length + 1}`);
        await click('#broker-configuration [aria-label="Go to JSON error"]');
        if (get(editor).selectionStart !== longLine.length || get(editor).scrollLeft <= 0) {
          throw new Error('JSON error is outside the visible line');
        }
        brokers.push({
          ...brokers[0], id: 'loop-copy', name: 'Loopback copy', clientId: 'desktop-copy', showInSidebar: false,
        });
        await input(editor, JSON.stringify(brokers));
        await click('#broker-configuration [aria-label="Format JSON"]:enabled');
        await waitFor(editor, JSON.stringify(brokers, null, 2));
        await waitFor('#broker-configuration .nx-json-key');
        await click(save + ':enabled');
        const copy = 'input[type="checkbox"][aria-label="Show Loopback copy in sidebar"]:not(:checked)';
        await waitFor('body:not(:has(#broker-configuration)) #broker-manager ' + copy);
        if (get('#brokers [aria-label="Connect to Loopback copy"]')) {
          throw new Error('Hidden copy appeared in sidebar');
        }
      }
      await click('#broker-manager [aria-label="Done"]');
      await new Promise(requestAnimationFrame);
      const message = await waitFor('#publish-message');
      if (get('#broker-manager')?.getClientRects().length || !message.getClientRects().length ||
          message.value !== '烟雾测试' || get('#publish-topic')?.value !== '/nexus/smoke') {
        throw new Error('Broker manager did not return to the publish draft');
      }
      if (Boolean(get('#brokers ' + disconnect)) !== show) throw new Error('Sidebar visibility reverted after Done');
    }
  }
  async function selectTopic(topic) {
    const tree = await waitFor('#topics');
    if (tree.hidden) await click('button[aria-controls="topics"]');
    const target = await waitFor('#topics [aria-label="View ' + topic + '"]');
    if (get('main').textContent.includes('All topics')) throw new Error('Unexpected All topics view');
    target.click();
  }
  async function checkTree(expected) {
    const drawer = get('#topics').hidden;
    if (drawer) await click('button[aria-controls="topics"]');
    await waitFor('#topics:not([hidden]) input[type="search"]');
    const paths = [...document.querySelectorAll('#topics [data-select]')].map(button => button.title);
    if (JSON.stringify(paths.sort()) !== JSON.stringify(expected.sort())) {
      throw new Error('Unexpected subscribed topic tree ' + JSON.stringify(paths));
    }
    if (drawer) await click('button[aria-controls="topics"]');
  }
  async function checkMessage(topic, payload = 'probe ' + topic) {
    await waitFor('nav [title="Messages"][aria-pressed="true"]');
    await selectTopic(topic);
    await waitFor('main [aria-label="Messages"]', payload);
  }
  async function checkEmptyHistory() {
    await waitFor('#history-broker[role="combobox"]');
    const field = await waitFor('#history-topic[role="combobox"]');
    if (field.value || get('#history-auto-refresh, #history-order, [aria-label="Message history"] article')) {
      throw new Error('History opened a query before topic selection');
    }
  }
  async function chooseHistory(kind, query, expected) {
    const selector = '#history-' + kind;
    await click(selector + ':enabled');
    await input(selector, query);
    const options = '[aria-label="Saved ' + kind + 's"] [role="option"]';
    await click(options, expected);
    await waitFor(selector + '[aria-expanded="false"]');
    if (get(selector).value !== expected) throw new Error('History did not select ' + expected);
  }
  async function checkHistoryRefresh() {
    const history = '[aria-label="Message history"]';
    const toggle = 'button#history-auto-refresh[role="switch"]';
    const row = history + ' article button[aria-expanded]';
    async function checkUpdate(selected, added, expected) {
      await click(row + '[aria-expanded="false"]', selected);
      const anchor = await waitFor(row + '[aria-expanded="true"]', selected);
      await new Promise(requestAnimationFrame);
      const before = anchor.getBoundingClientRect().top;
      if (!anchor.offsetHeight || before < 0 || before >= innerHeight) throw new Error('History row is not visible');
      await click(history + ' button[type="submit"]:enabled', 'Search');
      await waitFor(history + ' [aria-busy="false"]');
      if (!anchor.isConnected || !anchor.matches('[aria-expanded="true"]')) throw new Error('Search closed the selected message');
      await Events.Emit('smoke:history');
      await waitFor(row, added);
      await new Promise(requestAnimationFrame);
      const rows = [...document.querySelectorAll(row)];
      if (rows.length !== expected.length || expected.some((text, i) => !rows[i].textContent.includes(text))) {
        throw new Error('Unexpected history order ' + rows.map(button => button.textContent).join(', '));
      }
      const after = anchor.getBoundingClientRect().top;
      if (!anchor.isConnected || !anchor.matches('[aria-expanded="true"]') || Math.abs(before - after) > 1) {
        throw new Error('Selected history row changed during ' + added + ' (' + before + ' → ' + after + ')');
      }
    }

    await click('nav [title="History"]');
    await waitFor(row, '烟雾测试');
    if (get('#history-broker').value !== 'Loopback' || get('#history-topic').value !== '/nexus/smoke') {
      throw new Error('History did not use the selected topic and broker');
    }
    await chooseHistory('broker', 'copy', 'Loopback copy');
    await checkEmptyHistory();
    await waitFor('#brokers [aria-label="Disconnect Loopback"]');
    await chooseHistory('broker', '127.0.0.1', 'Loopback');
    await checkEmptyHistory();
    await chooseHistory('topic', 'smoke', '/nexus/smoke');
    await waitFor(row, '烟雾测试');
    await checkSelectedTopics();
    await waitFor('#history-order[aria-label="Sort oldest first"]');
    await click(toggle + '[aria-checked="false"]:enabled');
    await waitFor(toggle + '[aria-checked="true"]');
    await checkUpdate('烟雾测试', '逆序刷新', ['逆序刷新', '烟雾测试']);
    await click('#history-order:enabled');
    await waitFor('#history-order[aria-label="Sort newest first"]');
    await checkUpdate('逆序刷新', '顺序刷新', ['烟雾测试', '逆序刷新', '顺序刷新']);
    await click(toggle + '[aria-checked="true"]:enabled');
    await waitFor(toggle + '[aria-checked="false"]');
    await click('[aria-label="Disconnect Loopback"]');
    await waitFor('[aria-label="Connect to Loopback"]');
    await checkTree([]);
    await chooseHistory('topic', 'outside', '/outside');
    await waitFor(row, 'probe /outside');
    if (document.querySelectorAll(row).length !== 1) throw new Error('History mixed topics');
    if (!get('[aria-label="Connect to Loopback"]')) throw new Error('History started a live connection');
  }
  try {
    if (get('#brokers [aria-label="Manage brokers"]')) throw new Error('Duplicate broker management entry');
    await click('#brokers [aria-label="Manage saved libraries"]');
    await waitFor('dialog [aria-label="Library categories"]');
    await click('dialog [aria-label="Close"]');
    await checkBrokerTopics();
    await checkSavedBrokerPicker();
    await waitFor('#brokers [aria-label="Check for updates"][aria-expanded="false"] .lucide-monitor-down');
    if (get('dialog[open]')) throw new Error('Background update check opened a dialog');
    await click('[aria-label="Check for updates"]');
    await waitFor('dialog', 'Updates unavailable');
    await click('dialog [aria-label="Close"]');
    const dark = getComputedStyle(document.body).backgroundColor;
    await click('[aria-label="Switch to light mode"]');
    await waitFor('[aria-label="Switch to dark mode"]');
    await checkSavedBrokerPicker();
    await checkStorageSettings();
    if (dark === getComputedStyle(document.body).backgroundColor) throw new Error('Theme did not change');
    await click('nav [title="History"]');
    await checkEmptyHistory();
    await click('nav [title="Messages"]');
    await click('[aria-label="Connect to Loopback"]');
    await waitFor('[aria-label="Unsubscribe from /nexus/initial"]');
    await checkConnectionControls();
    await checkPaneWidths();
    await checkTree(['/', '/nexus', '/nexus/initial']);
    await checkSubscriptionPanel();
    await waitFor('[aria-label="Subscribe to #"][aria-pressed="false"]:enabled');
    await waitFor('[aria-label="Subscribe to /#"][aria-pressed="false"]:enabled');
    await click('[aria-label="Add to favorites /#"]');
    await waitFor('[aria-label="Remove from favorites /#"]');
    await click('#brokers [aria-label="Choose saved topics"]');
    await pick('/#');
    await unchecked('/#');
    await click('#brokers [aria-label="Choose saved topics"]');
    await pick('/mqtt_backend/#');
    await unchecked('/mqtt_backend/#');
    // Keep the broker's pre-click assertion independent of WebView timing.
    const ready = new Promise(resolve => Events.Once('smoke:ready', resolve));
    await Events.Emit('smoke:manual');
    await ready;
    await click('[aria-label="Subscribe to /#"]');
    await waitFor('[aria-label="Unsubscribe from /#"]');
    if (get('main article')) throw new Error('Message feed before selecting a topic');
    await checkMessage('/outside');

    await Events.Emit('smoke:drop');
    // Exact subscriptions are selectable even before the first message. Wait for
    // the wildcard to turn off so this click belongs to the new connection.
    await waitFor('[aria-label="Subscribe to /#"][aria-pressed="false"]:enabled');
    await waitFor('[aria-label="Subscribe to #"][aria-pressed="false"]:enabled');
    await checkMessage('/nexus/initial');
    await checkTree(['/', '/nexus', '/nexus/initial']);

    await unchecked('/mqtt_backend/#');
    await click('#brokers [aria-label="Choose saved topics"]');
    await pick('Quick');
    await unchecked('quick/+');
    await unchecked('/#');
    await waitFor('[aria-label="Unsubscribe from /nexus/initial"]');
    await click('[aria-label="Subscribe to quick/+"]');
    await waitFor('[aria-label="Unsubscribe from quick/+"]');
    await checkMessage('quick/sample');
    await click('#brokers [aria-label="Choose saved topics"]');
    await pick('quick/+ from Quick');
    await click('[aria-label="Unsubscribe from quick/+"]');
    await unchecked('quick/+');
    await checkTree(['/', '/nexus', '/nexus/initial']);

    await click('#brokers [aria-label="Edit Loopback"]');
    await click('dialog [aria-label="Topics"]');
    await pick('Narrow');
    checkRows(['/#', '#', '/nexus/initial', '/mqtt_backend/#', 'quick/+', '/nexus/+', 'other/#']);
    await click('dialog button[type="submit"]', 'Save Changes');
    await unchecked('/nexus/+');
    await unchecked('other/#');
    await click('[aria-label="Subscribe to /mqtt_backend/#"]');
    await click('[aria-label="Subscribe to /nexus/+"]');
    await checkSelectedTopics();
    await checkMessage('/mqtt_backend/status');
    await click('[aria-label="Toggle recent messages"][aria-pressed="false"]');
    await click('[aria-label="Close recent messages"]');
    await waitFor('[aria-label="Toggle recent messages"][aria-pressed="false"]');
    await click('#brokers li[data-connection="connected"] [aria-label="Disconnect"]');
    await waitFor('#brokers li[data-connection="disconnected"] [role="status"]', 'Disconnected');
    await click('#brokers li[data-connection="disconnected"] [aria-label="Reconnect"]');
    await checkSelectedTopics();
    await click('nav [title="Publish"]');
    await click('[aria-label="Topic source"] button', 'Custom');
    await input('input#publish-topic', '/nexus/smoke');
    await input('#publish-message', '{"id":9007199254740993}');
    await click('form:has(#publish-topic) [aria-label="Format JSON"]');
    await waitFor('#publish-message', '{\n  "id": 9007199254740993\n}');
    await input('#publish-message', '烟雾测试');
    await checkBrokerManager();
    await click('form:has(#publish-topic) button[type="submit"]:enabled');
    await waitFor('form:has(#publish-topic) [role="status"]', 'Sent to /nexus/smoke');
    await click('nav [title="Messages"]');
    await checkMessage('/nexus/smoke', '烟雾测试');
    await checkHistoryRefresh();
    // Exercise native window controls after the desktop has finished mapping the WebView.
    await checkWindowHeader();

    // Import a backup into the temporary profile and exit as soon as React reports success.
    const file = await waitFor('#brokers input[type="file"]');
    const backup = {
      format: 'mqtt-nexus-config', version: 1,
      data: {
        brokers: [], savedCredentials: [], savedTopicTemplates: [],
        savedHosts: [{ id: 'test', alias: '本机', host: 'localhost' }],
        theme: { mode: 'light', overlay: 'transparent' },
      },
    };
    const files = new DataTransfer();
    files.items.add(new File([JSON.stringify(backup)], 'smoke.json', { type: 'application/json' }));
    file.files = files.files;
    file.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor('dialog', 'Replace all settings');
    await click('dialog footer button', 'Replace');
    await waitFor('body', 'Configuration imported.');
    await Events.Emit('smoke:result', 'ok');
  } catch (error) {
    await Events.Emit('smoke:result', String(error));
  }
})();
