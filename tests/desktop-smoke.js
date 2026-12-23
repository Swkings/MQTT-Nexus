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
  async function checkSubscriptionPanel() {
    const panel = await waitFor('[aria-label="Subscriptions"]');
    const divider = await waitFor('[role="separator"][aria-label="Resize subscriptions"]');
    const height = () => panel.getBoundingClientRect().height;
    const resize = async key => {
      divider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await new Promise(requestAnimationFrame);
    };
    await resize('End');
    const max = height();
    if (max > innerHeight / 2 || max < get('#brokers').clientHeight / 2 - 1) {
      throw new Error('Invalid subscriptions height limit ' + max);
    }
    await resize('ArrowDown');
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
  async function checkBrokerManager() {
    const search = '#broker-manager input[type="search"]';
    const toggle = 'input[type="checkbox"][aria-label="Show Loopback in sidebar"]';
    const disconnect = '[aria-label="Disconnect Loopback"]';
    await waitFor('#brokers ' + disconnect);
    for (const [query, show] of [['127.0.0.1', false], ['Loopback', true]]) {
      await click('#brokers [aria-label="Manage brokers"]');
      await waitFor('#broker-manager ' + toggle);
      await input(search, 'no-such-broker');
      await waitFor(`#broker-manager:not(:has(${toggle}))`);
      await input(search, query);
      await click('#broker-manager ' + toggle + (show ? ':not(:checked)' : ':checked'));
      await waitFor(show ? '#brokers ' + disconnect : `#brokers:not(:has(${disconnect}))`);
      await waitFor('header [aria-label="Disconnect"]:enabled');
      if (show) {
        await click('#broker-manager [aria-label="Broker configuration"]');
        const editor = '#broker-configuration textarea[aria-label="Brokers JSON"]';
        const save = '#broker-configuration [aria-label="Save changes"]';
        const brokers = JSON.parse((await waitFor(editor, 'Loopback')).value);
        await input(editor, '[');
        await waitFor('#broker-configuration [role="alert"]');
        await waitFor(save + ':disabled');
        brokers.push({
          ...brokers[0], id: 'loop-copy', name: 'Loopback copy', clientId: 'desktop-copy', showInSidebar: false,
        });
        await input(editor, JSON.stringify(brokers));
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
  try {
    await checkBrokerTopics();
    await click('[aria-label="Check for updates"]');
    await waitFor('dialog', 'Updates unavailable');
    await click('dialog [aria-label="Close"]');
    const dark = getComputedStyle(document.body).backgroundColor;
    await click('[aria-label="Switch to light mode"]');
    await waitFor('[aria-label="Switch to dark mode"]');
    await click('[aria-label="Message storage"]');
    await waitFor('dialog', 'messages');
    await waitFor('dialog [name="minMessages"]');
    if (dark === getComputedStyle(document.body).backgroundColor) throw new Error('Theme did not change');
    await click('dialog [aria-label="Close"]');
    await click('[aria-label="Connect to Loopback"]');
    await waitFor('[aria-label="Unsubscribe from /nexus/initial"]');
    await checkSubscriptionPanel();
    await waitFor('[aria-label="Subscribe to #"][aria-pressed="false"]:enabled');
    await waitFor('[aria-label="Subscribe to /#"][aria-pressed="false"]:enabled');
    await click('[aria-label="Add to favorites /#"]');
    await waitFor('[aria-label="Remove from favorites /#"]');
    await click('#brokers button', 'Topics');
    await pick('/#');
    await unchecked('/#');
    await click('#brokers button', 'Topics');
    await pick('/mqtt_backend/#');
    await unchecked('/mqtt_backend/#');
    // Keep the broker's pre-click assertion independent of WebView timing.
    const ready = new Promise(resolve => Events.Once('smoke:ready', resolve));
    await Events.Emit('smoke:manual');
    await ready;
    await click('[aria-label="Subscribe to /#"]');
    await waitFor('[aria-label="Unsubscribe from /#"]');
    await waitFor('main article', 'probe /outside');

    await Events.Emit('smoke:drop');
    await waitFor('main article', 'probe /nexus/initial');
    await waitFor('[aria-label="Subscribe to /#"][aria-pressed="false"]:enabled');
    await waitFor('[aria-label="Subscribe to #"][aria-pressed="false"]:enabled');

    await unchecked('/mqtt_backend/#');
    await click('#brokers button', 'Topics');
    await pick('Quick');
    await unchecked('quick/+');
    await unchecked('/#');
    await waitFor('[aria-label="Unsubscribe from /nexus/initial"]');
    await click('[aria-label="Subscribe to quick/+"]');
    await waitFor('[aria-label="Unsubscribe from quick/+"]');
    await waitFor('main article', 'probe quick/sample');
    await click('#brokers button', 'Topics');
    await pick('quick/+ from Quick');
    await click('[aria-label="Unsubscribe from quick/+"]');
    await unchecked('quick/+');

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
    await waitFor('main article', 'probe /mqtt_backend/status');
    await click('[aria-label="Disconnect Loopback"]');
    await click('[aria-label="Connect to Loopback"]');
    await checkSelectedTopics();
    await click('nav [title="Publish"]');
    await input('input#publish-topic', '/nexus/smoke');
    await input('#publish-message', '烟雾测试');
    await checkBrokerManager();
    await click('form:has(#publish-topic) button[type="submit"]:enabled');
    await waitFor('form:has(#publish-topic) [role="status"]', 'Sent to /nexus/smoke');
    await click('nav [title="Messages"]');
    await waitFor('main article', '烟雾测试');
    await click('[aria-label="Disconnect Loopback"]');
    await click('nav [title="History"]');
    await input('#history-topic', '/nexus/smoke');
    await click('form:has(#history-topic) button[type="submit"]:enabled');
    await waitFor('[aria-label="Message history"]', '烟雾测试');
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
