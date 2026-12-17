import {createEventHub} from '../src/native/events';
import {createFakeEmitter} from '../src/testing/fakeNative';

function setup() {
  const emitter = createFakeEmitter();
  const create = jest.fn(() => emitter);
  return {emitter, create, hub: createEventHub(create)};
}

describe('event hub', () => {
  it('creates the emitter lazily and subscribes natively once per event', () => {
    const {emitter, create, hub} = setup();
    expect(create).not.toHaveBeenCalled();
    hub.on('onCallState', jest.fn());
    hub.on('onCallState', jest.fn());
    hub.on('onCallState', jest.fn());
    expect(create).toHaveBeenCalledTimes(1);
    expect(emitter.addCalls()).toBe(1);
    expect(emitter.activeCount('onCallState')).toBe(1);
    expect(hub.listenerCount()).toBe(1);
    expect(hub.handlerCount()).toBe(3);
  });

  it('delivers each payload to every handler of that event only', () => {
    const {emitter, hub} = setup();
    const a = jest.fn();
    const b = jest.fn();
    const other = jest.fn();
    hub.on('onNetworkState', a);
    hub.on('onNetworkState', b);
    hub.on('onError', other);
    emitter.emit('onNetworkState', {online: false});
    expect(a).toHaveBeenCalledWith({online: false});
    expect(b).toHaveBeenCalledWith({online: false});
    expect(other).not.toHaveBeenCalled();
  });

  it('keeps the native subscription until the last handler leaves', () => {
    const {emitter, hub} = setup();
    const off1 = hub.on('onError', jest.fn());
    const off2 = hub.on('onError', jest.fn());
    off1();
    expect(emitter.activeCount('onError')).toBe(1);
    off2();
    expect(emitter.activeCount('onError')).toBe(0);
    expect(hub.listenerCount()).toBe(0);
    expect(hub.handlerCount()).toBe(0);
  });

  it('unsubscribe is idempotent and cannot remove someone else', () => {
    const {emitter, hub} = setup();
    const off1 = hub.on('onError', jest.fn());
    hub.on('onError', jest.fn());
    off1();
    off1();
    expect(emitter.activeCount('onError')).toBe(1);
  });

  it('a handler registered twice is called twice and removed independently', () => {
    const {emitter, hub} = setup();
    const fn = jest.fn();
    const off1 = hub.on('onHostLost', fn);
    hub.on('onHostLost', fn);
    emitter.emit('onHostLost', {name: 'x', roomId: 'R'});
    expect(fn).toHaveBeenCalledTimes(2);
    off1();
    emitter.emit('onHostLost', {name: 'x', roomId: 'R'});
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('does not deliver after unsubscribe', () => {
    const {emitter, hub} = setup();
    const fn = jest.fn();
    const off = hub.on('onPeerState', fn);
    off();
    emitter.emit('onPeerState', {connected: true, name: 'a'});
    expect(fn).not.toHaveBeenCalled();
  });

  it('no duplicate native listeners after many mount/unmount cycles', () => {
    const {emitter, hub} = setup();
    for (let i = 0; i < 25; i += 1) {
      const offs = [
        hub.on('onCallState', jest.fn()),
        hub.on('onMediaState', jest.fn()),
        hub.on('onError', jest.fn()),
      ];
      expect(emitter.activeCount()).toBe(3);
      offs.forEach(off => off());
      expect(emitter.activeCount()).toBe(0);
    }
    expect(hub.listenerCount()).toBe(0);
  });

  it('one throwing handler does not stop the others', () => {
    const {emitter, hub} = setup();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const good = jest.fn();
    hub.on('onError', () => {
      throw new Error('boom');
    });
    hub.on('onError', good);
    emitter.emit('onError', {code: 'BUSY', message: 'x'});
    expect(good).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a handler may unsubscribe itself while the event is delivered', () => {
    const {emitter, hub} = setup();
    const second = jest.fn();
    const off: () => void = hub.on('onError', () => off());
    hub.on('onError', second);
    emitter.emit('onError', {code: 'BUSY', message: 'x'});
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('if creating the emitter fails nothing is left registered', () => {
    const hub = createEventHub(() => {
      throw new Error('no module');
    });
    expect(() => hub.on('onError', jest.fn())).toThrow('no module');
    expect(hub.listenerCount()).toBe(0);
    expect(hub.handlerCount()).toBe(0);
  });

  it('dispose removes everything', () => {
    const {emitter, hub} = setup();
    hub.on('onError', jest.fn());
    hub.on('onCallState', jest.fn());
    hub.dispose();
    expect(emitter.activeCount()).toBe(0);
    expect(hub.handlerCount()).toBe(0);
  });
});
