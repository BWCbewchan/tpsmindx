(() => {
  // Scratch reads theme preferences at startup. Keep them within this sandboxed frame.
  const preferences = new Map();
  Object.defineProperty(document, 'cookie', {
    get: () => Array.from(preferences, ([key, value]) => `${key}=${value}`).join('; '),
    set: (entry) => {
      const pair = entry.split(';', 1)[0];
      const separator = pair.indexOf('=');
      if (separator !== -1) preferences.set(pair.slice(0, separator), pair.slice(separator + 1));
    },
  });

  window.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(location.hash.slice(1));
    const channel = params.get('channel');
    const viewOnly = params.get('view') === '1';
    const parentOrigin = location.origin;
    const reply = (kind, values, transfer = []) => {
      window.parent.postMessage({ channel, kind, ...values }, parentOrigin, transfer);
    };
    const fail = (message) => {
      const error = document.getElementById('error');
      error.textContent = message;
      error.hidden = false;
      reply('error', { message });
    };
    if (!channel || !window.GUI) {
      fail('Chưa tải được trình biên tập Scratch.');
      return;
    }

    try {
      const { EditorState, ScratchStorage, buildDefaultProject, createStandaloneRoot, defaultProjectId, setAppElement } = window.GUI;
      const container = document.getElementById('editor');
      const scratchStorage = new ScratchStorage();
      const cacheDefaultProject = (translate) => {
        for (const asset of buildDefaultProject(translate)) {
          scratchStorage.builtinHelper._store(
            scratchStorage.AssetType[asset.assetType],
            scratchStorage.DataFormat[asset.dataFormat],
            asset.data,
            asset.id,
          );
        }
      };
      cacheDefaultProject();
      scratchStorage.addWebStore(
        [scratchStorage.AssetType.ImageBitmap, scratchStorage.AssetType.ImageVector, scratchStorage.AssetType.Sound],
        (asset) => `https://assets.scratch.mit.edu/internalapi/asset/${asset.assetId}.${asset.dataFormat}/get/`,
      );

      const state = new EditorState({
        locale: 'vi',
        isPlayerOnly: viewOnly,
        showTelemetryModal: false,
      }, () => ({
        storage: {
          scratchStorage,
          setTranslatorFunction: cacheDefaultProject,
          saveProject: async () => { throw new Error('Lưu dự án từ TPS.'); },
        },
        onAnalyticsEvent() {},
      }));
      setAppElement(container);
      const gui = createStandaloneRoot(state, container);
      let vm;
      let announced = false;

      window.addEventListener('message', async (event) => {
        if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.channel !== channel) return;
        const { kind, requestId, bytes } = event.data;
        if (kind === 'ping') {
          if (announced || vm?.runtime?.targets?.length) {
            announced = true;
            reply('ready', {});
          }
          return;
        }
        if (!announced || !vm) return;
        try {
          if (kind === 'load' && bytes instanceof ArrayBuffer) {
            await vm.loadProject(bytes);
            reply('loaded', { requestId });
          } else if (kind === 'export' && !viewOnly && typeof requestId === 'string') {
            const project = await vm.saveProjectSb3();
            const contents = await project.arrayBuffer();
            const title = state.store.getState().scratchGui.projectTitle;
            reply('project', { requestId, bytes: contents, title }, [contents]);
          }
        } catch {
          reply('failed', { requestId, message: 'Scratch chưa xử lý được dự án này. Em hãy thử lại.' });
        }
      });

      gui.render({
        basePath: 'https://unpkg.com/@scratch/scratch-gui@16.1.0/dist/',
        projectId: defaultProjectId,
        canEditTitle: !viewOnly,
        canSave: false,
        canSaveAsCopy: false,
        showComingSoon: false,
        onVmInit: (instance) => { vm = instance; },
        onProjectLoaded: () => {
          if (announced) return;
          announced = true;
          reply('ready', {});
        },
      });
    } catch {
      fail('Không khởi động được trình biên tập Scratch trên thiết bị này.');
    }
  }, { once: true });
})();
