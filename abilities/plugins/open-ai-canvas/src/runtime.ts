/**
 * 受管服务生命周期适配。
 *
 * 只处理服务安装、启动、停止、健康状态和宿主服务 API 适配。
 * 画布业务逻辑（MCP 工具）在 server/boot.mjs 中实现。
 */
import type { PluginContext, PluginServiceStatus } from "./runtime-contract";
import { SERVICE_ID } from "./runtime-contract";
import { BridgeExecutor } from "./features/canvas-workspace/bridge-executor";
import { BridgeChannelError, provisionBridgeChannel } from "./features/canvas-workspace/bridge-channel";
import {
  CANVAS_MEDIA_PROVIDER_ID,
  readCanvasCatalog,
  registerCanvasMediaProvider,
  type CanvasCatalogEntry,
} from "./features/canvas-workspace/canvas-media-provider";

export type CanvasPhase = "idle" | "installing" | "starting" | "running" | "stopping" | "error";

export interface CanvasState {
  phase: CanvasPhase;
  baseUrl?: string;
  messageKey?: string;
  /** 具体到这台机器的补充信息：当前平台 / 已发布平台、下载进度、后端报错原文。 */
  detail?: string;
  busy: boolean;
  /** 地址栏该用的地址：稳定 origin（ADR-0010），旧 shim 下是宿主端口。 */
  origin?: string;
  /** 画布上游版本（ADR-0001 兼容节），来自发布清单的 upstream.tag。 */
  canvasVersion?: string;
  /**
   * 上游基线提交（来自清单 upstream.commit）。
   *
   * 为什么还要 commit：canvasVersion 是发布 tag，而载荷的内容常常领先于 tag
   * （上游发 tag 慢一拍），只显示 tag 会误导用户以为画布落后。commit 才是内容标识。
   */
  canvasCommit?: string;
  /** 会话没了（从未登录或后端回401）。视图据此提示去浏览器重新登录，而不是把 401 显成普通错误。 */
  loginRequired?: boolean;
  /** 本机平台标识（darwin-arm64 等）。报障时它比任何描述都有用。 */
  platform?: string;
  /** 已发布运行时载荷的平台列表，来自探针；旧 shim 不给。 */
  supportedPlatforms?: string[];
  /** 服务输出尾部（ADR-0001 决策 5）：启动失败时用户不必去翻日志文件。 */
  log?: string;
  bridge: BridgeState;
  workflow?: WorkflowState;
  /** 载荷传输进度（ADR-0011）。只在准备期有值，ready 后清掉。 */
  progress?: TransferProgress;
  /** 载荷版本，来自发布清单。能回答「这台机器装的是哪一版画布运行时」。 */
  payloadVersion?: string;
  /** 工具目录（/__canvas/tools）。首次打开工具页才拉，不拖慢首屏。 */
  tools?: ToolSummary[];
  toolsError?: string;
  /** 画布后端的「功能开放」开关（只读），/__canvas/features 归一后的结果。 */
  features?: FeatureSwitches;
  featuresError?: string;
  /** 载荷更新状态（ADR-0017）。undefined 表示还没查过。 */
  update?: UpdateState;
}

/** 下载/解包阶段的可观测进度。0 字节是常态，不能当成「没在动」。 */
export interface TransferProgress {
  stage?: string;
  percent: number;
  receivedBytes: number;
  totalBytes: number;
  speed: number;
  etaSeconds: number;
  fileName?: string;
}

/** MCP 工具目录项：视图只展示名称/说明/分组，不消费 inputSchema。 */
export interface ToolSummary {
  name: string;
  description: string;
  group: string;
}

/**
 * 画布后端的「功能开放」状态。
 *
 * 侧边栏少哪几项完全由这些布尔值决定（图片生成/视频生成默认关闭），所以「画布看起来
 * 缺功能」和「画布版本旧」是两回事，视图必须能把两者分开说清楚。
 */
export interface FeatureSwitches {
  /** 开关本体，key 与后端 JSON 名一致。 */
  items: Record<string, boolean>;
  /** 后端是否被管理员改过。false 表示全走默认值。 */
  configured: boolean;
  /** 画布自己的管理页路径，由 shim 给出，客户端不硬编码。 */
  settingsPath?: string;
}

/** shim 记下的「最近一次 apply_workflow」（ADR-0007 决策 5）。 */
export interface WorkflowState {
  at: number;
  canvasId: string;
  revision: number;
  nodes: number;
  edges: number;
  operations: number;
  generationCount: number;
  /** true 表示这次没有新建节点，只是按 key 改了已有节点。 */
  idempotent: boolean;
}

/** shim 的 GET /__canvas/update-check 回执（归一后的子集）。 */
export interface UpdateState {
  /** 正在发请求；界面据此把按钮转圈，而不是把旧结果当成最新。 */
  checking?: boolean;
  /** 正在下载 + 切版本 + 重启，分钟级。 */
  upgrading?: boolean;
  /** 运行时随插件发布（bundled）：没有可升级的东西，按钮应置灰。 */
  bundled?: boolean;
  /** 当前生效的载荷版本。 */
  current?: string;
  /** 发布清单里的版本；查不到时为空。 */
  available?: string;
  upgradeAvailable?: boolean;
  /** 安装时间与来源（来自载荷目录里的 .payload.json），用于回答「这版是什么时候装的」。 */
  installedAt?: string;
  installedSource?: string;
  upstreamCurrent?: string | null;
  upstreamAvailable?: string | null;
  checkedAt?: number;
  /** i18n 键：成功、无更新、失败各自不同，不拼中文。 */
  noticeKey?: string;
  detail?: string;
  errorCode?: string;
}

export interface BridgeState {
  /** 执行器在跑，画布发来的 chat 请求才会真正被宿住模型处理。 */
  executorOnline: boolean;
  /** 宿住推给 shim 的文本模型数。0 表示还不能接。 */
  models: number;
  busy: boolean;
  noticeKey?: string;
  detail?: string;
  /** 画布模型目录里各类模型的数量（ADR-0013）。undefined 表示还没读。 */
  counts?: { text: number; image: number; video: number; audio: number };
  /** 目录里的模型本体。界面要按名字列出来，光有计数说服不了用户「已经读到你的模型」。 */
  catalog?: CanvasCatalogEntry[];
  /** 已经接进宿主的媒体模型数；undefined 表示本次会话还没注册。 */
  mediaRegistered?: number;
  /**
   * 宿主侧读回确认的模型数。
   *
   * `mediaRegistered` 是插件**发出去**的条数，这个是 `ctx.media.listProviders()` 读回来
   * 的数——两者不一致就说明宿主没接受这次注册（权限被撤、id 冲突、激活已释放）。只报前者
   * 等于拿自己发的请求当成功证据，正是 CWE-602 那类错误。
   */
  hostModels?: number;
  /** 宿主列表里到底有没有我们的 Provider。false 时界面要明说「宿主没接上」。 */
  hostVerified?: boolean;
  /** 上一次「让画布用上 Astravia 的模型」的读回结果（ADR-0015）：只算画布目录确认可用的。 */
  projection?: { requested: number; usable: number; blocked: number; missing: number; removed: number };
}

/** 同一个错误码的提示间隔：桥重试很密，不合并就会堆出几十条一样的气泡。 */
const NOTIFY_DEDUPE_MS = 60_000;
/** 气泡自动消失时间；不给这个值宿主会当成常驻错误。 */
const NOTIFY_DURATION_MS = 8_000;

export type CanvasStateListener = (state: CanvasState) => void;

const READY_TIMEOUT_MS = 130_000;
const READY_POLL_INTERVAL_MS = 500;
/** 单次状态探测的超时。端口没监听时 fetch 会立刻失败，这个值只兜住半开连接。 */
const SYNC_RETRY_MS = 45_000;
const PROBE_TIMEOUT_MS = 2_500;
/**
 * 检查更新的超时。shim 那一侧要先去取一次清单，离线或 CDN 卡住时它会挂很久；
 * 没有上限的话界面会永远停在「正在检查」，按钮也一直置灰。升级请求刻意不给超时——它本来就慢。
 */
const UPDATE_CHECK_TIMEOUT_MS = 20_000;

/**
 * 包内服务工件：plugin.json#providers.services[].runtime.platforms 里登记的同一份 shim。
 * 构建脚本把 server/boot.mjs 拷成 public/assets/boot.mjs，vite 再原样挪进
 * dist/assets/，打包器从那里取。所以包内路径是 dist/assets/boot.mjs ——
 * 改成 dist/ 根下会被 .astraviapkg 的白名单漏掉。
 */
const ARTIFACT_PATH = "dist/assets/boot.mjs";
/** 与 runtime.platforms[].artifacts[].destination 一致（archive: "file" 时是文件路径）。 */
const ARTIFACT_DESTINATION = "server/boot.mjs";
/**
 * shim 自述状态端点（ADR-0004 决策 2）。
 *
 * 宿主的 /api/health/ready 恒 200（ADR-0003 决策 5：非 200 会被宿主 SIGKILL 并连锁重试），
 * 所以它只能回答「进程通不通」，不能回答「画布能不能用」。真正的就绪判据在这里。
 */
const STATE_PATH = "/__canvas/state";

/**
 * plugin.json 里 runtime.platforms 的键集，由 vite.config.ts 在构建期注入。
 *
 * 为什么需要它：宿主的 install() 用 `${process.platform}-${process.arch}` 取
 * runtime.platforms[tag]，取不到就抛 "Service runtime does not support platform …"，
 * 插件只能落到 error.installFailed，用户看不到平台名，也猜不到该换机器。
 * 所以在调用 install 之前先自己比对一次，不把宿主的英文异常当作诊断结论。
 *
 * 为空表示注入缺失（例如直接跑未打包源码），此时不拦，退回宿主行为。
 */
declare const __SUPPORTED_PLATFORMS__: string[] | undefined;
const SUPPORTED_PLATFORMS: string[] =
  typeof __SUPPORTED_PLATFORMS__ === "undefined" ? [] : __SUPPORTED_PLATFORMS__;

/** shim 的 GET /__canvas/state 响应（字段见 server/boot.mjs 的 stateSnapshot）。 */
interface ServiceProbe {
  phase?: string;
  code?: string | null;
  error?: string | null;
  stage?: string;
  message?: string;
  percent?: number;
  platform?: string;
  supported?: string[];
  ready?: boolean;
  backend?: boolean;
  bridge?: { executorOnline?: boolean; models?: number };
  workflow?: WorkflowState | null;
  // ADR-0010：shim 争到固定回环端口时会给出该 origin；插件用它开画布，
  // 让浏览器标签页落在稳定 origin 上（localStorage 不会因端口漂移而丢失）。
  origin?: string;
  originPinned?: boolean;
  // ADR-0001 兼容节 + ADR-0002 决策 4：上游版本与登录态。旧 shim 没这些字段，一律可选。
  canvasVersion?: string | null;
  canvasCommit?: string | null;
  payloadVersion?: string | null;
  session?: { present?: boolean; storage?: string };
  // ADR-0011：准备期的可观测进度。旧 shim 没这些字段，一律可选。
  receivedBytes?: number;
  totalBytes?: number;
  speed?: number;
  etaSeconds?: number;
  fileName?: string | null;
}

/** 失败码 → i18n key。文案会变，code 不变，不要靠中文子串匹配。 */
const FAILURE_MESSAGE_KEYS: Record<string, string> = {
  "platform-unsupported": "error.platformUnsupported",
  "payload-unreachable": "error.payloadUnreachable",
  "payload-checksum-mismatch": "error.payloadCorrupt",
  "payload-extract-failed": "error.payloadExtract",
  "backend-spawn-failed": "error.backendFailed",
  "backend-exited": "error.backendFailed",
  // 载荷缺前端产物：后端能起、健康门也过，但打开画布只会看到一段 404。
  // 必须在准备阶段就带着 code 停下来（ADR-0008）。
  "web-bundle-missing": "error.webBundleMissing",
};

/** 宿主 install() 的载荷格式是 base64 字符串；分块拼接，避开 fromCharCode 的参数上限。 */
function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(index, index + chunkSize)));
  }
  return btoa(parts.join(""));
}

function phaseFromServiceStatus(status: PluginServiceStatus): CanvasPhase {
  switch (status.phase as string) {
    case "ready":
      return "running";
    case "installing":
      return "installing";
    case "starting":
      return "starting";
    case "stopping":
      return "stopping";
    case "failed":
      return "error";
    default:
      return "idle";
  }
}

/** 把探针里的进度压成一行给界面看：阶段 · 43% · 或「本机平台不在已发布列表里」。 */
function progressDetail(probe: ServiceProbe): string | undefined {
  const parts: string[] = [];
  const supported = probe.supported ?? [];
  if (probe.platform && supported.length > 0 && !supported.includes(probe.platform)) {
    parts.push(`${probe.platform} → ${supported.join(" / ")}`);
  }
  if (probe.stage) parts.push(probe.stage);
  const percent = typeof probe.percent === "number" ? probe.percent : 0;
  if (percent > 0 && percent < 100) parts.push(`${Math.round(percent)}%`);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/**
 * 把探针里的字节数收成进度对象。
 *
 * ready 时返回 undefined：画布已经在跑，进度条再留着只会让人以为还有事没做完。
 * 旧 shim 不带这些字段时也返回 undefined（而不是 0%），视图据此不画进度条——
 * 「不知道」和「0%」在界面上必须长得不一样。
 */
function transferProgress(probe: ServiceProbe): TransferProgress | undefined {
  if (probe.phase === "ready") return undefined;
  const receivedBytes = typeof probe.receivedBytes === "number" ? probe.receivedBytes : 0;
  const totalBytes = typeof probe.totalBytes === "number" ? probe.totalBytes : 0;
  const percent = typeof probe.percent === "number" ? probe.percent : 0;
  if (receivedBytes === 0 && totalBytes === 0 && percent === 0 && !probe.stage) return undefined;
  return {
    stage: probe.stage,
    percent,
    receivedBytes,
    totalBytes,
    speed: typeof probe.speed === "number" ? probe.speed : 0,
    etaSeconds: typeof probe.etaSeconds === "number" ? probe.etaSeconds : 0,
    fileName: probe.fileName ?? undefined,
  };
}

/**
 * 取服务输出尾部（ADR-0001 决策 5）。
 *
 * 宿主把进程 stdout/stderr 记在 PluginServiceStatus.recentOutput 里，界面本来就拿得到，
 * 以前没接上，启动失败时用户只能看到一句错误码。只留最后 40 行：块头是准备阶段的进度日志，
 * 真正有用的错误通常在末尾，全量贴上去反而找不到。
 */
function tailLog(output: string | undefined, lines = 40): string | undefined {
  if (!output) return undefined;
  const kept = output.trimEnd().split("\n").slice(-lines).join("\n");
  return kept || undefined;
}

export class CanvasController {
  private readonly ctx: PluginContext;
  private readonly listeners = new Set<CanvasStateListener>();
  /** 每个错误码上次弹气泡的时间，用来给持续重试的失败合并提示。 */
  private readonly notifiedAt = new Map<string, number>();
  private state: CanvasState = {
    phase: "idle",
    busy: false,
    bridge: { executorOnline: false, models: 0, busy: false },
  };
  private bridgeExecutor: BridgeExecutor | undefined;
  private statusDisposable: { dispose(): void } | undefined;
  private subscribed = false;
  private pendingNotify = false;
  private operationInFlight = false;
  private installAttempted = false;
  private disposed = false;
  /** 服务基址随宿主分配的端口变化，每次启动都重新解析。 */
  private baseUrl: string | undefined;
  /** ADR-0010：浏览器该落在的 origin（shim 抢到固定端口时才有），与宿主端口分开记。 */
  private origin: string | undefined;

  constructor(ctx: PluginContext) {
    this.ctx = ctx;
  }

  getState(): CanvasState {
    return this.state;
  }

	/**
	 * 拉一次 shim 自述状态并广播。
	 *
	 * 下载/解包期间宿主不会推 statusChange，面板与标签卡只看事件就永远停在
	 * 「启动中…」这一个静态文案上。让可见的界面自己按秒拉一次——
	 * 不可见时没人调，不会白白抳。
	 */
	async refreshProgress(): Promise<void> {
		if (this.disposed) return;
		const probe = await this.probeState();
		if (this.disposed || !probe) return;
		if (probe.phase === "ready") {
			if (this.state.phase !== "running") this.applyReady();
			return;
		}
		if (probe.phase === "failed") {
			if (this.state.phase !== "error") this.failFromProbe(probe);
			return;
		}
		this.setState({
			phase: this.state.phase === "running" ? "starting" : this.state.phase,
			detail: progressDetail(probe),
			progress: transferProgress(probe),
			busy: true,
		});
	}

  subscribe(listener: CanvasStateListener): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  /**
   * 状态只推进不抖动。宿主每次服务状态变化都会回调进来，而 setState 以前无条件新建
   * 对象并同步通知，视图着就会重渲染——同一个 phase 反复到达时尤其明显。
   * 现在：值没变就不通知；同一微任务里的多次 patch 合并成一次广播。
   */
  private setState(patch: Partial<CanvasState>): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof CanvasState>) {
      if (this.state[key] !== patch[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    this.scheduleNotify();
  }

  private scheduleNotify(): void {
    if (this.pendingNotify || this.disposed) return;
    this.pendingNotify = true;
    queueMicrotask(() => {
      this.pendingNotify = false;
      if (this.disposed) return;
      const snapshot = this.state;
      for (const listener of Array.from(this.listeners)) listener(snapshot);
    });
  }

  /**
   * 桥的字段全是标量，逐项比一次再决定要不要广播。直接 setState 会因为换了对象
   * 而每次都通知，视图跟着每轮轮询重渲染。
   */
  private patchWorkflow(workflow: WorkflowState | null): void {
    const current = this.state.workflow ?? null;
    // 同一份记录每次探测都会回来，引用不同但内容相同，没必要重渲染。
    const same =
      (workflow === null && current === null) ||
      (workflow !== null && current !== null && JSON.stringify(workflow) === JSON.stringify(current));
    if (same) return;
    this.setState({ workflow: workflow ?? undefined });
  }

  private patchBridge(patch: Partial<BridgeState>): void {
    const next = { ...this.state.bridge, ...patch };
    const keys = Object.keys(next) as Array<keyof BridgeState>;
    if (keys.every((key) => next[key] === this.state.bridge[key])) return;
    this.setState({ bridge: next });
  }

  /** 与 patchBridge 同理：只写真正变了的字段，避免每次轮询都触发一次视图重渲染。 */
  private patchUpdate(patch: Partial<UpdateState>): void {
    const next: UpdateState = { ...(this.state.update ?? {}), ...patch };
    const keys = Object.keys(next) as Array<keyof UpdateState>;
    const current = this.state.update ?? {};
    if (keys.every((key) => next[key] === current[key])) return;
    this.setState({ update: next });
  }

  /** 与 patchUpdate 同理：features 是对象，裸 setState 会每轮探针都广播一次。 */
  private patchFeatures(patch: Partial<FeatureSwitches>): void {
    const next: FeatureSwitches = { ...(this.state.features ?? { items: {}, configured: false }), ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.state.features)) return;
    this.setState({ features: next });
  }

  private fail(messageKey: string, detail?: string): void {
    this.setState({ phase: "error", messageKey, detail, busy: false });
  }

  /** 按 shim 报的 code 选文案，并把后端原文一并带上——「装失败了请重装」会把人带偏。 */
  private failFromProbe(probe: ServiceProbe): void {
    const code = typeof probe.code === "string" ? probe.code : "";
    this.fail(FAILURE_MESSAGE_KEYS[code] ?? "error.startFailed", probe.error ?? progressDetail(probe));
  }

  /**
   * 未发布的平台返回一句可复制的原因，已发布返回 undefined。
   *
   * 问不到平台（SDK 旧版 / 调用失败）时返回 undefined：宁可照旧走宿主流程，
   * 也不要拿一个猜出来的平台名去否定用户的机器。
   */
  private async unsupportedPlatform(): Promise<string | undefined> {
    if (SUPPORTED_PLATFORMS.length === 0) return undefined;
    // 旧宿主没有 getPlatform 时是同步 TypeError，.catch 接不住，所以先包成 Promise。
    const platform = await Promise.resolve()
      .then(() => this.ctx.services.getPlatform())
      .catch(() => undefined);
    const tag = platform?.tag;
    if (!tag || SUPPORTED_PLATFORMS.includes(tag)) return undefined;
    return this.ctx.i18n.t("error.platformUnsupportedDetail", {
      platform: tag,
      supported: SUPPORTED_PLATFORMS.join(", "),
    });
  }

  /** 解析当前服务基址；宿主换端口后要能重新取到。 */
  private async resolveBaseUrl(): Promise<string | undefined> {
    if (this.baseUrl) return this.baseUrl;
    const connection = await this.ctx.services.connection(SERVICE_ID).catch(() => undefined);
    if (!connection?.baseUrl) return undefined;
    this.baseUrl = connection.baseUrl.replace(/\/+$/, "");
    return this.baseUrl;
  }

  /**
   * 读 shim 自述状态。返回 undefined 表示「问不到」：端口还没监听、shim 是旧版本、
   * 或者宿主没给连接信息。调用方在这种情况退回宿主状态判定，不要当成失败。
   */
  private async probeState(): Promise<ServiceProbe | undefined> {
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await fetch(`${baseUrl}${STATE_PATH}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) return undefined;
      const data = (await response.json()) as ServiceProbe;
      if (data?.workflow !== undefined) {
        this.patchWorkflow(data.workflow);
      }
      if (data?.bridge) {
        this.patchBridge({
          executorOnline: Boolean(data.bridge.executorOnline),
          models: typeof data.bridge.models === "number" ? data.bridge.models : 0,
        });
      }
      // ADR-0010：shim 自述的 origin 才是「该放进地址栏的地址」。旧 shim 没这个字段，
      // 此时保持 undefined，openInBrowser 自然回退到宿主端口。
      if (typeof data?.origin === "string" && /^http:\/\/127\.0\.0\.1:\d+$/.test(data.origin)) {
        this.origin = data.origin;
      }
      // ADR-0001 兼容节与 ADR-0002 决策 4：版本、登录态随状态一起下发，视图不必再发一次请求。
      // 后端回 401 时 shim 会把 session.present 置回 false，所以这里不需要另开探测。
      const version = typeof data?.canvasVersion === "string" ? data.canvasVersion : undefined;
      const loginRequired = data?.session ? !data.session.present : undefined;
      this.setState({
        origin: this.origin,
        canvasVersion: version,
        canvasCommit: typeof data?.canvasCommit === "string" ? data.canvasCommit : undefined,
        loginRequired,
        platform: typeof data?.platform === "string" ? data.platform : undefined,
        supportedPlatforms: Array.isArray(data?.supported) ? data.supported : undefined,
        payloadVersion: typeof data?.payloadVersion === "string" ? data.payloadVersion : undefined,
        progress: transferProgress(data),
      });
      return data && typeof data.phase === "string" ? data : undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 宿主说 ready 只代表 shim 的端口通了；画布可用与否问 shim 自己。 */
  private async confirmReady(): Promise<void> {
    const probe = await this.probeState();
    if (!probe) {
      this.applyReady();
      return;
    }
    if (probe.phase === "ready") {
      this.applyReady();
      return;
    }
    if (probe.phase === "failed") {
      this.failFromProbe(probe);
      return;
    }
    this.setState({ phase: "starting", messageKey: undefined, detail: progressDetail(probe), busy: true });
  }

  async ensureLoaded(): Promise<void> {
    if (this.disposed) return;
    // 订阅只建一次：以前每次激活都卸了重建，旧句柄不清就会叠加回调。
    if (!this.subscribed) {
      this.subscribed = true;
      this.statusDisposable = this.ctx.services.onStatusChange((status) => {
        void this.handleStatusChange(status);
      });
    }
    // 先于宿主状态：未发布平台的宿主状态永远是 failed，它解释不了原因。
    const unsupported = await this.unsupportedPlatform();
    if (unsupported) {
      if (this.state.messageKey !== "error.platformUnsupported") {
        this.fail("error.platformUnsupported", unsupported);
      }
      return;
    }
    const status = await this.ctx.services.getStatus(SERVICE_ID).catch(() => undefined);
    if (!status) return;
    // ADR-0001 决策 5：宿主已把进程输出交到手上（PluginServiceStatus.recentOutput），
    // 不接就只能让用户去翻日志文件。
    this.setState({ log: tailLog(status.recentOutput) });
    const phase = phaseFromServiceStatus(status);
    if (phase === "running") {
      // 不再直接 applyReady()：宿主 ready 是「端口通了」，准备失败时它也是 ready。
      await this.confirmReady();
      return;
    }
    this.setState({
      phase,
      messageKey: status.phase === "failed" ? "error.serviceFailed" : undefined,
    });
  }

  private async handleStatusChange(status: {
    serviceId: string;
    phase: string;
    message?: string;
    recentOutput?: string;
  }): Promise<void> {
    if (this.disposed || status.serviceId !== SERVICE_ID) return;
    if (status.recentOutput) this.setState({ log: tailLog(status.recentOutput) });
    if (this.disposed || status.serviceId !== SERVICE_ID) return;
    const phase = phaseFromServiceStatus(status as never);
    if (phase === "running") {
      await this.confirmReady();
      return;
    }
    if (phase === "error") {
      const probe = await this.probeState();
      if (probe?.phase === "failed") {
        this.failFromProbe(probe);
        return;
      }
      this.setState({ phase, messageKey: "error.serviceFailed", busy: false });
      return;
    }
    this.setState({ phase, busy: phase === "installing" || phase === "starting" || phase === "stopping" });
  }

  private applyReady(): void {
    if (this.disposed) return;
    this.setState({ phase: "running", messageKey: undefined, detail: undefined, progress: undefined, busy: false });
    // 就绪即自动双向同步一次（ADR-0017）。幂等，且带单次守卫，重复进画布不会重复写渠道。
    void this.autoSyncModels();
    // 功能开关也是「就绪后才读得到」的东西，顺手取一次，概览页不必等用户点。
    void this.loadFeatures();
  }

  async ensureRunning(): Promise<void> {
    if (this.disposed || this.operationInFlight) return;
    this.operationInFlight = true;
    // 端口可能已经变了：每次启动都重新解析基址。
    this.baseUrl = undefined;
    // 固定 origin 兜要重新问：旧实例抢到的端口，新实例未必还能拿到。
    this.origin = undefined;
    this.setState({ busy: true });
    try {
      // 必须在 install() 之前：宿主在那里抛英文异常，用户只会看到「安装失败」。
      const unsupported = await this.unsupportedPlatform();
      if (unsupported) {
        this.fail("error.platformUnsupported", unsupported);
        return;
      }
      let status = await this.ctx.services.getStatus(SERVICE_ID);
      if (status.phase === "ready" && status.installed !== false) {
        const probe = await this.probeState();
        if (!probe || probe.phase === "ready") {
          this.applyReady();
          // 服务已就绪时点「启动」也直接进画布，避免按钮看着没反应。
          void this.openInBrowser().catch(() => undefined);
          return;
        }
        if (probe.phase === "failed") {
          this.failFromProbe(probe);
          return;
        }
      }
      if (!status.installed) {
        // 一次会话只装一次：装好后宿主缺的只是 start()，而 install 失败时反复重试
        // 只会让按钮一直转圈。真装坏了让用户重装插件，而不是无限循环。
        if (this.installAttempted) {
          throw new Error(this.ctx.i18n.t("error.installRetry"));
        }
        this.installAttempted = true;
        // 宿主拒绝在子进程存活时替换运行时；stop() 幂等，兼做旧实例清理。
        this.setState({ phase: "stopping" });
        await this.ctx.services.stop(SERVICE_ID).catch(() => undefined);
        this.setState({ phase: "installing" });
        const data = await this.fetchArtifactBase64();
        status = await this.ctx.services.install(SERVICE_ID, [
          { destination: ARTIFACT_DESTINATION, data },
        ]);
      }
      if (status.phase !== "ready") {
        this.setState({ phase: "starting", messageKey: undefined, detail: undefined });
        await this.ctx.services.start(SERVICE_ID);
      }
      // waitForReady 自己负责落失败文案（按 code），所以这里只看结论。
      if ((await this.waitForReady()) !== "ready") return;
      this.applyReady();
      // 与开源桌面壳一致：后端就绪即进入画布，不再要求用户回头再点一次「打开浏览器」。
      // 打开动作失败（例如宿主未授予 shell.openExternal）不影响服务已就绪的事实。
      void this.openInBrowser().catch(() => undefined);
    } catch (error) {
      this.fail("error.installFailed");
      void this.notifyError(error);
    } finally {
      this.operationInFlight = false;
      this.setState({ busy: false });
    }
  }

  /**
   * 轮询 shim 自述状态直到 ready / failed / 超时。
   *
   * 以前这里读的是宿主 getStatus()，而宿主靠 /api/health/ready 的 200 判就绪——
   * 准备期与永久失败都是 200，于是界面先显示「运行中」，再跳到「运行时准备失败」。
   */
	private async waitForReady(): Promise<"ready" | "failed" | "timeout"> {
		let deadline = Date.now() + READY_TIMEOUT_MS;
		// 首次下载 250 MB payload 要十几分钟，远超 READY_TIMEOUT_MS。
		// 只要还在灌字节，就把截止时间往后推——否则「启动画布」永远以「启动失败」收场，
		// 而实际上服务正在后台下载、稍后会成功。
		let lastReceived = -1;
		for (;;) {
			const probe = await this.probeState();
			if (probe) {
				if (probe.phase === "ready") return "ready";
				if (probe.phase === "failed") {
					this.failFromProbe(probe);
					return "failed";
				}
				const received = typeof probe.receivedBytes === "number" ? probe.receivedBytes : 0;
				if (received > lastReceived) {
					lastReceived = received;
					deadline = Date.now() + READY_TIMEOUT_MS;
				}
				this.setState({ detail: progressDetail(probe), progress: transferProgress(probe) });
      } else {
        // 探针不可达（旧 shim / 端口尚未监听）：退回宿主状态，保持旧行为可用。
        const status = await this.ctx.services.getStatus(SERVICE_ID).catch(() => undefined);
        if (status?.phase === "ready") return "ready";
        if (status?.phase === "failed") {
          this.fail("error.serviceFailed");
          return "failed";
        }
        if (status?.phase === "stopped") {
          this.fail("error.startFailed");
          return "failed";
        }
      }
      if (Date.now() >= deadline) {
        this.fail("error.startFailed", this.state.detail);
        return "timeout";
      }
      await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS));
    }
  }

  /** 读取包内服务工件并转 base64——宿主 install() 要求与 platform.artifacts 一一对应。 */
  private async fetchArtifactBase64(): Promise<string> {
    const plugin = this.ctx.plugin;
    const url = `astravia-plugin://${plugin.id}/versions/${plugin.version}/${ARTIFACT_PATH}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load bundled service runtime: ${response.status} ${response.statusText}`);
    }
    return toBase64(new Uint8Array(await response.arrayBuffer()));
  }

  async stop(): Promise<void> {
    if (this.disposed || this.operationInFlight) return;
    this.operationInFlight = true;
    this.baseUrl = undefined;
    this.origin = undefined;
    // 停掉以后下一次就绪要重同步：渠道与媒体注册都绑在旧端口上。
    this.autoSyncDone = false;
    this.setState({ phase: "stopping", busy: true });
    try {
      await this.ctx.services.stop(SERVICE_ID);
      this.setState({ phase: "idle", messageKey: undefined, detail: undefined, busy: false });
    } catch (error) {
      this.fail("error.stopFailed");
      void this.notifyError(error);
    } finally {
      this.operationInFlight = false;
      this.setState({ busy: false });
    }
  }

  /**
   * 重启：先停再启。
   *
   * 为什么需要单独一个动作：界面上以前只有「停止」和「启动」，而用户遇到的多是
   * 「进程还在、后端僵了」——它既不是停止也不是首次启动，只能靠两次点击碰运气。
   * stop() 是幂等的，所以无论当前什么状态都是「停干净再起」。
   */
  async restart(): Promise<void> {
    if (this.disposed || this.operationInFlight) return;
    await this.stop();
    await this.ensureRunning();
  }

  async openInBrowser(): Promise<boolean> {
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) return false;
    // 优先用 shim 自述的固定 origin：直接落到 localStorage 长期所在的那个地址，
    // 不依赖 302 到到位（旧 shim 没这个字段，就还是宿主端口）。ADR-0010。
    await this.ctx.ui.openExternal(`${this.origin ?? baseUrl}/`);
    return true;
  }

  /** 打开画布自己的某个页面（目前只有管理页）。跳转而不是重建一套 UI。 */
  async openCanvasPath(pathname: string): Promise<void> {
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) return;
    await this.ctx.ui.openExternal(`${this.origin ?? baseUrl}${pathname}`);
  }

  /**
   * 清掉下载残留并让下一次启动从头拉（ADR-0011）。
   *
   * 失败后 data/runtime 里会留下整个 `.partial.zip` 与 `.partN`，为续传保留基线；
   * 但如果分片本身已经不可信（陈旧字节、半途停机），续传就是反复撞同一面墙。
   * 这里只删中间产物，不碰已安装的运行时目录。
   */
  async clearPayloadResidue(): Promise<{ removed: number; freedBytes: number } | undefined> {
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) return undefined;
    try {
      const response = await fetch(`${baseUrl}/__canvas/payload/reset`, { method: "POST" });
      if (!response.ok) return undefined;
      const body = (await response.json()) as { removed?: string[]; freedBytes?: number };
      return { removed: body.removed?.length ?? 0, freedBytes: body.freedBytes ?? 0 };
    } catch {
      return undefined;
    }
  }

  /**
   * 问一次「上游有没有新版运行时」（ADR-0017）。
   *
   * 只读探测：不改运行态，也不自动下载——自动拉起 200 MB 下载应当由用户点。
   * 失败回 noticeKey + detail，不当成致命错误：查不到更新是常态。
   */
  async checkForUpdates(): Promise<void> {
    if (this.disposed || this.state.update?.checking) return;
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) {
      this.patchUpdate({ checking: false, noticeKey: "update.unreachable" });
      return;
    }
    this.patchUpdate({ checking: true, noticeKey: undefined, detail: undefined, errorCode: undefined });
    try {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), UPDATE_CHECK_TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/__canvas/update-check`, { cache: "no-store", signal: abort.signal });
      } finally {
        clearTimeout(timer);
      }
      const body = (await response.json()) as {
        ok?: boolean;
        code?: string;
        message?: string;
        bundled?: boolean;
        current?: string;
        available?: string;
        upgradeAvailable?: boolean;
        checkedAt?: number;
        note?: string;
        upstream?: { current?: string | null; available?: string | null };
        installed?: { installedAt?: string; source?: string } | null;
      };
      if (!body?.ok) {
        this.patchUpdate({
          checking: false,
          noticeKey: "update.checkFailed",
          errorCode: body?.code,
          detail: body?.message,
          checkedAt: Date.now(),
        });
        return;
      }
      this.patchUpdate({
        checking: false,
        bundled: Boolean(body.bundled),
        current: body.current,
        available: body.available,
        upgradeAvailable: Boolean(body.upgradeAvailable),
        checkedAt: body.checkedAt ?? Date.now(),
        installedAt: body.installed?.installedAt,
        installedSource: body.installed?.source,
        upstreamCurrent: body.upstream?.current ?? null,
        upstreamAvailable: body.upstream?.available ?? null,
        noticeKey: body.upgradeAvailable ? "update.available" : body.note ? "update.upToDate" : undefined,
        detail: body.note,
        errorCode: undefined,
      });
    } catch (error) {
      this.patchUpdate({
        checking: false,
        noticeKey: "update.unreachable",
        errorCode: "update-unreachable",
        detail: error instanceof Error ? error.message : String(error),
        checkedAt: Date.now(),
      });
    }
  }

  /**
   * 下载并切到清单里的新版运行时（ADR-0017）。
   *
   * 不调 stop()：shim 进程本身要留着——它手里有会话 cookie、模型桥和运维路由，
   * 而且重启一个后端比重新 install 一个服务快得多。重启用 shim 内部完成。
   */
  async upgradeRuntime(): Promise<boolean> {
    if (this.disposed || this.operationInFlight || this.state.update?.upgrading) return false;
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) {
      this.patchUpdate({ noticeKey: "update.unreachable" });
      return false;
    }
    this.operationInFlight = true;
    this.setState({ busy: true });
    this.patchUpdate({ upgrading: true, noticeKey: undefined, detail: undefined, errorCode: undefined });
    try {
      const response = await fetch(`${baseUrl}/__canvas/upgrade`, { method: "POST" });
      const body = (await response.json()) as {
        ok?: boolean;
        upgraded?: boolean;
        rolledBack?: boolean;
        code?: string;
        message?: string;
        error?: string;
        to?: string;
        upstream?: string | null;
      };
      if (!body?.ok || !body.upgraded) {
        // 回滚成功也算「服务还能用」，所以回到 running 而不是 error：任务失败不等于画布挂了。
        this.patchUpdate({
          upgrading: false,
          errorCode: body?.code ?? "payload-upgrade-failed",
          detail: body?.message ?? body?.error,
          noticeKey: body?.rolledBack ? "update.rolledBack" : "update.upgradeFailed",
          checkedAt: Date.now(),
        });
        await this.probeState();
        return false;
      }
      await this.probeState();
      this.patchUpdate({
        upgrading: false,
        current: body.to,
        available: body.to,
        upgradeAvailable: false,
        upstreamCurrent: body.upstream ?? null,
        upstreamAvailable: body.upstream ?? null,
        installedAt: new Date().toISOString(),
        checkedAt: Date.now(),
        noticeKey: "update.upgraded",
        detail: undefined,
        errorCode: undefined,
      });
      // 运行时换了：模型桥与媒体注册都指向旧后端，重同步一次（ADR-0017）。
      this.autoSyncDone = false;
      await this.autoSyncModels();
      return true;
    } catch (error) {
      this.patchUpdate({
        upgrading: false,
        noticeKey: "update.upgradeFailed",
        errorCode: "payload-upgrade-failed",
        detail: error instanceof Error ? error.message : String(error),
        checkedAt: Date.now(),
      });
      return false;
    } finally {
      this.operationInFlight = false;
      this.setState({ busy: false });
      this.patchUpdate({ upgrading: false });
    }
  }

  /** 用户手动重同步：把单次守卫放回未完成态再走一遍（界面上的「重新同步」按钮）。 */
  async resyncModels(): Promise<void> {
    if (this.disposed) return;
    this.autoSyncDone = false;
    // 手动重同步：允许把每个模型的能力/价格重新写一遍（自动同步只补缺）。
    this.refreshAllModels = true;
    try {
      await this.autoSyncModels();
    } finally {
      this.refreshAllModels = false;
    }
  }
	getBaseUrl(): string | undefined {
		return this.baseUrl;
	}

	/**
	 * 活动面板 iframe 该加载的地址：优先固定 origin。
	 *
	 * 宿主给的是随机端口的 baseUrl，而登录态、localStorage、已装技能都绑定在固定
	 * origin 上（ADR-0010）。iframe 用随机端口时，用户在系统浏览器里登录完，面板里
	 * 看到的还是另一个 origin 的世界——表现就是「浏览器能登录，插件侧登不上」。
	 */
	getViewUrl(): string | undefined {
		return this.origin ?? this.baseUrl;
	}

  /**
   * 拉一次工具目录（/__canvas/tools）。
   *
   * 工具清单是插件相对上游的增量价值，不拉到界面上，用户只能从 agent 的回复里猜它能干什么。
   * 只拉一次：工具集随 shim 版本变，而 shim 在插件生命周期内不会换。失败不报错，
   * 只置 toolsError——「服务没起」本来就是这个页面的常态。
   */
  async loadToolCatalog(force = false): Promise<void> {
    if (this.disposed) return;
    if (!force && (this.state.tools || this.state.toolsError === "pending")) return;
    // force 才清缓存：失败后再点「重试」原本会命中 `this.state.tools` 的短路，
    // 按钮点了没反应——这正是「工具列表永远 0 组」的成因。
    if (force) this.setState({ tools: undefined });
    this.setState({ toolsError: "pending" });
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) {
      this.setState({ toolsError: "unreachable" });
      return;
    }
    try {
      const response = await fetch(`${baseUrl}/__canvas/tools`, { cache: "no-store" });
      if (!response.ok) {
        this.setState({ toolsError: "unreachable" });
        return;
      }
      const body = (await response.json()) as { tools?: ToolSummary[] };
      const tools = Array.isArray(body.tools) ? body.tools : [];
      this.setState({ tools, toolsError: tools.length > 0 ? undefined : "unreachable" });
    } catch {
      this.setState({ toolsError: "unreachable" });
    }
  }

  /**
   * 读画布后端的「功能开放」开关（shim 的 /__canvas/features，只读代理）。
   *
   * 为什么要读：侧边栏少了「图片生成」「视频生成」时用户会直接怀疑版本旧，而真相通常
   * 是后端这两个开关默认关。把开关状态摆到概览页，并给一条直达管理页的链接，比解释
   * 「它不是 bug」有用。force 给「重新读取」按钮用。
   */
  async loadFeatures(force = false): Promise<void> {
    if (this.disposed) return;
    if (!force && (this.state.features || this.state.featuresError === "pending")) return;
    this.setState({ featuresError: "pending" });
    const baseUrl = await this.resolveBaseUrl();
    if (!baseUrl) {
      this.setState({ featuresError: "unreachable" });
      return;
    }
    try {
      const response = await fetch(`${baseUrl}/__canvas/features`, { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        features?: Record<string, unknown>;
        settingsPath?: string;
      } | null;
      if (!response.ok || !body?.ok || !body.features) {
        // 401 是「还没登录画布」，不是故障：两者在界面上要给不同的下一步动作。
        this.setState({
          featuresError: body?.code === "canvas-login-required" ? "loginRequired" : "unavailable",
        });
        return;
      }
      const items: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(body.features)) {
        // `configured` 是「管理员改过没有」的标记，不是开关：当成开关会多出一行
        // `features.name.configured`，既没含义也没有对应的后端功能。
        if (key === "configured") continue;
        if (typeof value === "boolean") items[key] = value;
      }
      this.patchFeatures({
        items,
        configured: body.features.configured === true,
        settingsPath: typeof body.settingsPath === "string" ? body.settingsPath : undefined,
      });
      this.setState({ featuresError: undefined });
    } catch {
      this.setState({ featuresError: "unreachable" });
    }
  }

  /**
   * 重新读取全部读数：会话、功能开关、工具目录、画布模型目录。
   *
   * 这四个读数的失败原因通常是同一个（画布没起、会话没捕获、地址变了）。上一版各自
   * 一条「重试」，用户得逐个点、逐个等，漏掉一个就以为页面坏了。这里先问一次 shim
   * 拿会话与端口，再把能拉的都重拉一遍。
   */
  async reloadAll(): Promise<void> {
    if (this.disposed) return;
    await this.probeState();
    await Promise.all([this.loadFeatures(true), this.loadToolCatalog(true)]);
    if (this.state.phase === "running") await this.refreshCanvasCatalog();
  }

  /**
   * 启动模型桥的执行侧（ADR-0006 决策 1）。它只负责长轮询取任务，不关心画布是否
   * 已经启动——shim 不在时自然重试，宿主也不会因此报错。
   */
  startBridge(): void {
    if (this.bridgeExecutor || this.disposed) return;
    this.bridgeExecutor = new BridgeExecutor(this.ctx);
    this.bridgeExecutor.start();
  }

  /**
   * 把宿主的文本模型投影成画布渠道模型（ADR-0015）。
   *
   * 「投影」不是建一条渠道：画布创作页读 `GET /api/model-catalog`，只有启用的渠道 +
   * 启用的渠道模型 + 可解析的能力配置 + 有效价格档同时成立，模型才会被算成可用。
   * 所以 `provisionBridgeChannel` 写完后会读回同一张目录，这里报的是**目录确认的条数**，
   * 不是自己发出去的条数。
   */
  async connectHostModelsToCanvas(): Promise<void> {
    await this.runBridgeAction(async () => {
      const baseUrl = await this.resolveBaseUrl();
      // 同 autoSync：渠道地址钉在稳定 origin，不用宿主随机端口。
      const probe = await this.probeState();
      const pinOrigin = typeof probe?.origin === "string" && probe.origin ? probe.origin : baseUrl;
	      const result = await provisionBridgeChannel(this.ctx, pinOrigin, { refreshAll: true });
      this.patchBridge({
        noticeKey: result.created ? "bridge.channelCreated" : "bridge.channelUpdated",
        detail: `${result.usable.length}/${result.requested.length} usable · ${result.blocked.length} blocked · ${result.missing.length} missing`,
        projection: {
          requested: result.requested.length,
          usable: result.usable.length,
          blocked: result.blocked.length,
          missing: result.missing.length,
          removed: result.removed,
        },
      });
    });
  }

  /** 读画布模型目录，只更新界面计数，不注册任何东西（ADR-0013）。 */
  async refreshCanvasCatalog(): Promise<void> {
    await this.runBridgeAction(async () => {
      const catalog = await readCanvasCatalog(this.ctx);
      this.patchBridge({
        counts: catalog.counts,
        catalog: catalog.models,
        detail: `${catalog.models.length} models`,
      });
    });
  }

  /**
   * 把画布里的图片/视频模型注册成宿主的媒体 Provider（ADR-0013）。
   *
   * 显式动作、可重复执行：重复点击先 dispose 上一份注册，宿主不会留下多份同名 Provider。
   */
  async connectCanvasMediaToHost(): Promise<void> {
    await this.runBridgeAction(async () => {
      this.canvasMediaRegistration?.dispose();
      this.canvasMediaRegistration = undefined;
      const { result, dispose, view } = await registerCanvasMediaProvider(this.ctx);
      this.canvasMediaRegistration = { dispose };
      const host = await this.verifyHostRegistration();
      this.patchBridge({
        counts: result.counts,
        catalog: view.models,
        mediaRegistered: result.supported,
        hostModels: host?.models,
        hostVerified: host?.verified,
        noticeKey: host && !host.verified ? "bridge.hostMissing" : "bridge.mediaRegistered",
        detail:
          result.unsupported > 0
            ? `image ${result.counts.image}, video ${result.counts.video} · ${result.unsupported} unsupported`
            : `image ${result.counts.image}, video ${result.counts.video}`,
      });
    });
  }

  /**
   * 读回宿主侧实际登记的模型数。
   *
   * 宿主把插件 Provider 的 id 记成 `<pluginId>:<localId>`，所以按后缀匹配。读不到列表
   * 时返回 undefined（不是 0）：那说明查询本身失败，不能据此说「宿主一个都没接」。
   */
  private async verifyHostRegistration(): Promise<{ verified: boolean; models: number } | undefined> {
    const listed = await Promise.resolve()
      .then(() => this.ctx.media.listProviders())
      .catch(() => undefined);
    if (!listed) return undefined;
    const mine = listed.find(
      (provider) => provider.id === CANVAS_MEDIA_PROVIDER_ID || provider.id.endsWith(`:${CANVAS_MEDIA_PROVIDER_ID}`),
    );
    if (!mine) return { verified: false, models: 0 };
    const models = mine.capabilities.reduce((total, capability) => {
      if (capability.operation !== "generate") return total;
      return total + (capability.models?.length ?? 1);
    }, 0);
    return { verified: true, models };
  }

  /**
   * 撤销媒体注册（ADR-0013 决策 4：生命周期归插件，用户能自己收回）。
   *
   * 只删宿主里的 Provider，不动画布里的任何配置。
   */
  async disconnectCanvasMediaFromHost(): Promise<void> {
    await this.runBridgeAction(async () => {
      this.canvasMediaRegistration?.dispose();
      this.canvasMediaRegistration = undefined;
      this.patchBridge({
        mediaRegistered: undefined,
        hostModels: undefined,
        hostVerified: undefined,
        noticeKey: "bridge.mediaDisconnected",
      });
    });
  }

  private canvasMediaRegistration: { dispose(): void } | undefined;
  /**
   * 自动同步只在成功跑完一次后置位（每次就绪/升级后重置）。
   *
   * 以前是进函数就置 true：画布未登录、端口未监听这类一次失败，就把「自愈」永久关掉，
   * 之后即使登录了也不会再同步——用户看到的就是「同步过一次之后永远坏着」。
   */
  private autoSyncDone = false;
  /** 手动「重新同步」期间为 true：允许把每个模型重新写一遍。 */
  private refreshAllModels = false;
  /** 同步进行中：界面的「重新同步」会被连点，并发跑会重复 dispose/注册媒体。 */
  private syncing = false;

  /**
   * 就绪后自动双向同步模型（ADR-0017）。
   *
   * 为什么自动：用户配好模型再打开画布，发现画布看不到宿主模型、宿主也看不到画布模型，
   * 这是最容易被当成「插件坏了」的现象。两个方向都幂等（渠道 upsert、媒体先 dispose
   * 再注册），所以不需要开关。
   *
   * 失败只写 noticeKey，不弹 toast：画布未登录时这些请求全是 401，弹一堆提示只会盖住真正的原因。
   */
  private async autoSyncModels(): Promise<void> {
    if (this.disposed || this.autoSyncDone || this.syncing) return;
    this.syncing = true;
    try {
      this.startBridge();
      const baseUrl = await this.resolveBaseUrl();
      if (!baseUrl) return;
      // 渠道地址用稳定 origin：宿主给的 baseUrl 是随机端口，写进渠道后重启即失效。
      // 先探一次状态，shim 的 origin 就在它的自述里（旧 shim 没有这个字段时退回 baseUrl）。
      const probe = await this.probeState();
      const pinOrigin = typeof probe?.origin === "string" && probe.origin ? probe.origin : baseUrl;
      const ok = await this.syncBothWays(baseUrl, pinOrigin);
      // 只有「两个方向都没报错」才算同步完成。上一版无论成败都置 true：一次 401（会话还没
      // 捕获）就把自愈永久关掉，之后登录了也不会再同步——用户看到的就是「同步一直不正常」。
      if (ok) {
        this.autoSyncDone = true;
        this.clearSyncRetry();
      } else {
        this.scheduleSyncRetry();
      }
    } finally {
      this.syncing = false;
    }
  }

  /** 同步失败后的补试定时器；就绪阶段的重试不做，等 phases 到 running 再说。 */
  private syncRetryTimer: ReturnType<typeof setTimeout> | undefined;

  private scheduleSyncRetry(): void {
    if (this.disposed || this.syncRetryTimer) return;
    this.syncRetryTimer = setTimeout(() => {
      this.syncRetryTimer = undefined;
      if (this.state.phase === "running") void this.autoSyncModels();
    }, SYNC_RETRY_MS);
  }

  private clearSyncRetry(): void {
    if (!this.syncRetryTimer) return;
    clearTimeout(this.syncRetryTimer);
    this.syncRetryTimer = undefined;
  }

  /**
   * 真正的双向同步：两个方向各自 try/catch，一个方向失败不影响另一个。
   *
   * 返回值是「两个方向都成功」。启动早期的 `bridge-token-missing` 与「画布没有媒体模型」
   * 不算失败：前者是桥还没握手，后者是用户的画布本来就没配图片/视频模型——都不该挡住
   * 下次补试，也不该盖掉另一个方向已经成功的事实。
   */
  private async syncBothWays(baseUrl: string, pinOrigin = baseUrl): Promise<boolean> {
    const patch: Partial<BridgeState> = {};
    const notes: string[] = [];
    let failure: unknown;

    // 宿主文本模型 → 画布渠道（渠道地址用稳定 origin）
    try {
      const projection = await provisionBridgeChannel(this.ctx, pinOrigin, { refreshAll: this.refreshAllModels });
      patch.projection = {
        requested: projection.requested.length,
        usable: projection.usable.length,
        blocked: projection.blocked.length,
        missing: projection.missing.length,
        removed: projection.removed,
      };
      notes.push(`${projection.usable.length}/${projection.requested.length} host→canvas`);
    } catch (error) {
      failure = error;
    }

    // 画布图片/视频模型 → 宿主媒体 Provider
    try {
      this.canvasMediaRegistration?.dispose();
      this.canvasMediaRegistration = undefined;
      const { result, dispose, view } = await registerCanvasMediaProvider(this.ctx);
      this.canvasMediaRegistration = { dispose };
      patch.counts = result.counts;
      patch.catalog = view.models;
      patch.mediaRegistered = result.supported;
      const host = await this.verifyHostRegistration();
      patch.hostModels = host?.models;
      patch.hostVerified = host?.verified;
      notes.push(`${result.supported} canvas→host`);
    } catch (error) {
      const code = error instanceof BridgeChannelError ? error.code : undefined;
      if (code !== "no-media-models" && code !== "bridge-token-missing") failure ??= error;
    }

    if (notes.length > 0) {
      patch.detail = notes.join(" · ");
      if (failure === undefined) patch.noticeKey = "bridge.autoSynced";
    }
    if (failure !== undefined) {
      const code = failure instanceof BridgeChannelError ? failure.code : "canvas-channel-write-failed";
      patch.noticeKey = `bridge.error.${code}`;
      patch.detail = notes.length > 0 ? notes.join(" · ") : patch.detail;
    }
    this.patchBridge(patch);
    // 顺手查一次版本：清单在准备阶段已经取过，peek 走的是同一份缓存，不会多一次网络往返。
    void this.checkForUpdates();
    return failure === undefined;
  }

  private async runBridgeAction(action: () => Promise<void>): Promise<void> {
    if (this.state.bridge.busy) return;
    this.patchBridge({ busy: true, noticeKey: undefined, detail: undefined });
    try {
      await action();
    } catch (error) {
      const code = error instanceof BridgeChannelError ? error.code : "canvas-channel-write-failed";
      this.patchBridge({ noticeKey: `bridge.error.${code}`, detail: error instanceof Error ? error.message : undefined });
      // 「需要登录」是一次状态变化，不是一次性失败：标到 state 上，界面顶部会出现登录入口。
      // 只靠气泡的话，用户关掉气泡就再也找不到该做什么。
      if (code === "canvas-login-required") this.setState({ loginRequired: true });
      void this.notifyError(error);
    } finally {
      this.patchBridge({ busy: false });
    }
  }

  /**
   * 失败时的气泡。
   *
   * 两个约束来自实测：桥会**持续重试**（通道没连上时每秒一次），而 `notify({ error })` 不带
   * `durationMs` 时宿主把它当常驻错误，于是右下角几分钟内堆出几十条一模一样的气泡。
   * 因此：
   * - 同一个错误码在一个窗口内只提示一次；窗口内再失败只更新状态，不再弹气泡；
   * - 明确给 `durationMs`，气泡会自己消失；
   * - 「需要登录」不发气泡，改成状态（`loginRequired`），界面上本来就有对应的一行入口。
   */
  private async notifyError(error: unknown): Promise<void> {
    const code = error instanceof BridgeChannelError ? error.code : "canvas-channel-write-failed";
    if (code === "canvas-login-required") return;

    const now = Date.now();
    const seen = this.notifiedAt.get(code);
    if (seen !== undefined && now - seen < NOTIFY_DEDUPE_MS) return;
    this.notifiedAt.set(code, now);

    try {
      this.ctx.ui.notify({
        message: this.ctx.i18n.t("error.toast"),
        error: error instanceof Error ? error : new Error(String(error)),
        durationMs: NOTIFY_DURATION_MS,
      });
    } catch {
      // 通知失败不改变业务流程结果
    }
  }

  navBadge(): { kind: "accent" } | { kind: "danger" } | null {
    switch (this.state.phase) {
      case "running":
      case "installing":
      case "starting":
      case "stopping":
        return { kind: "accent" };
      case "error":
        return { kind: "danger" };
      default:
        return null;
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.pendingNotify = false;
    this.subscribed = false;
    this.clearSyncRetry();
    this.bridgeExecutor?.stop();
    this.bridgeExecutor = undefined;
    // 插件卸载后宿主不该继续拿到已失效的媒体 Provider（ADR-0013）。
    this.canvasMediaRegistration?.dispose();
    this.canvasMediaRegistration = undefined;
    this.statusDisposable?.dispose();
    this.statusDisposable = undefined;
    this.listeners.clear();
  }
}
