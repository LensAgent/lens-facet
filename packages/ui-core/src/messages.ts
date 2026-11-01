import { usePreferences } from './local-preferences.js'

const english = {
  language: 'Language', appearance: 'Appearance', light: 'Light', dark: 'Dark', system: 'System',
  enterBehavior: 'Enter key behavior', enterSend: 'Enter sends · Shift+Enter for newline',
  enterNewline: 'Enter inserts a newline · Cmd/Ctrl+Enter sends',
  openNavigation: 'Open navigation', closeNavigation: 'Close navigation', resizeNavigation: 'Resize navigation',
  newTask: 'New Task', projects: 'Projects', hideSearch: 'Hide search', searchProjects: 'Search projects',
  hideProjectSearch: 'Hide project search', searchProject: 'Search project', projectListOptions: 'Project list options',
  show: 'Show', activeProjects: 'Active projects', activeAndArchived: 'Active and archived', archivedOnly: 'Archived only',
  newProject: 'New Project', createProject: 'Create a Project from an authorized server directory',
  controlCenter: 'Control center', backToSession: 'Back to session', controlCenterSections: 'Control center sections', advanced: 'Advanced',
  general: 'General', models: 'Models', mcp: 'MCP', audit: 'Audit', runtime: 'Runtime', dashboard: 'Dashboard',
  tasks: 'Tasks', agents: 'Agents', calls: 'Calls', history: 'History', context: 'Context', results: 'Results',
  settings: 'Settings', runtimeRoles: 'Runtime Roles', policy: 'Policy', tools: 'Tools', lsp: 'LSP',
  diagnostics: 'Diagnostics', apis: 'APIs', logs: 'Logs', retry: 'Retry', reconnect: 'Reconnect',
  pairingRequired: 'Pairing required', disconnected: 'Disconnected', health: 'Health check', ready: 'Ready check',
  subscribing: 'Subscribing', snapshot: 'Snapshot', synced: 'Synchronized', resyncing: 'Resynchronizing',
  pairGate: 'PairGate', error: 'Error', nextRetry: 'Next retry {time}.',
  chooseModelForTask: 'Choose the model for this new task', chooseProvider: 'Choose a configured provider',
  switchTask: 'Switch to an existing task', chooseModel: 'Choose a model', chooseProviderTitle: 'Choose a provider',
  switchTaskTitle: 'Switch to a task', tokenCount: '{count} tokens', oneModel: '{count} model', modelCount: '{count} models',
  waitingConnection: 'Waiting for connection…', chooseProjectToStart: 'Create or choose a project to start', promptPlaceholder: 'What should Lens do?',
  insertCommand: 'Insert a command', initialInstructions: 'Initial instructions', preview: 'Preview', noInitialInstructions: 'No initial instructions.',
  suppressInitialDefault: 'No initial instructions for this session', configuredInitialVersion: 'Configured default, version {version}',
  useDefault: 'Use default', policyPreset: 'Policy preset', noPolicyPreset: 'No policy preset', noPolicyPresets: 'No policy presets available',
  model: 'Model', projectDefaultModel: 'Project default model', projectDefault: 'Project default', reasoningEffort: 'Reasoning effort', startTask: 'Start task',
  background: 'Background image', choosePng: 'Choose PNG', clearBackground: 'Remove image', backgroundOpacity: 'Image opacity',
  backgroundInvalid: 'The selected file is not a valid PNG image.', backgroundSize: 'The PNG file must be at most 8 MiB.',
  backgroundDimensions: 'The image must be at most 4096 pixels per side and 8 megapixels.',
  backgroundUnsupported: 'This browser cannot process background images.', backgroundStorage: 'The browser could not read or save the background image.'
} as const

type MessageKey = keyof typeof english
type Messages = Readonly<Record<MessageKey, string>>

const chinese: Messages = {
  language: '语言', appearance: '外观', light: '浅色', dark: '深色', system: '跟随系统',
  enterBehavior: '回车键行为', enterSend: '回车发送 · Shift+回车换行',
  enterNewline: '回车换行 · Cmd/Ctrl+回车发送',
  openNavigation: '打开导航', closeNavigation: '关闭导航', resizeNavigation: '调整导航宽度',
  newTask: '新建任务', projects: '项目', hideSearch: '隐藏搜索', searchProjects: '搜索项目',
  hideProjectSearch: '隐藏项目搜索', searchProject: '搜索项目', projectListOptions: '项目列表选项',
  show: '显示', activeProjects: '进行中的项目', activeAndArchived: '进行中和已归档', archivedOnly: '仅已归档',
  newProject: '新建项目', createProject: '从服务器已授权的目录创建项目',
  controlCenter: '控制中心', backToSession: '返回会话', controlCenterSections: '控制中心分区', advanced: '高级',
  general: '通用', models: '模型', mcp: 'MCP', audit: '审计', runtime: '运行时', dashboard: '概览',
  tasks: '任务', agents: 'Agent', calls: '调用', history: '历史', context: '上下文', results: '结果',
  settings: '设置', runtimeRoles: '运行角色', policy: '策略', tools: '工具', lsp: 'LSP',
  diagnostics: '诊断', apis: 'API', logs: '日志', retry: '重试', reconnect: '重新连接',
  pairingRequired: '需要配对', disconnected: '未连接', health: '健康检查', ready: '就绪检查',
  subscribing: '正在订阅', snapshot: '快照', synced: '已同步', resyncing: '正在重新同步',
  pairGate: '配对验证', error: '错误', nextRetry: '下次重试时间：{time}。',
  chooseModelForTask: '为新任务选择模型', chooseProvider: '选择已配置的供应商',
  switchTask: '切换到现有任务', chooseModel: '选择模型', chooseProviderTitle: '选择供应商',
  switchTaskTitle: '切换任务', tokenCount: '{count} 个 token', oneModel: '{count} 个模型', modelCount: '{count} 个模型',
  waitingConnection: '正在等待连接…', chooseProjectToStart: '创建或选择项目以开始', promptPlaceholder: '让 Lens 做什么？',
  insertCommand: '插入命令', initialInstructions: '初始化指令', preview: '预览', noInitialInstructions: '无初始化指令。',
  suppressInitialDefault: '此会话不使用初始化指令', configuredInitialVersion: '已配置的默认指令，版本 {version}',
  useDefault: '恢复默认', policyPreset: '策略预设', noPolicyPreset: '无策略预设', noPolicyPresets: '没有可用的策略预设',
  model: '模型', projectDefaultModel: '项目默认模型', projectDefault: '项目默认', reasoningEffort: '推理强度', startTask: '开始任务',
  background: '背景图片', choosePng: '选择 PNG', clearBackground: '移除图片', backgroundOpacity: '图片不透明度',
  backgroundInvalid: '所选文件不是有效的 PNG 图片。', backgroundSize: 'PNG 文件不能超过 8 MiB。',
  backgroundDimensions: '图片每边不能超过 4096 像素，总像素不能超过 800 万。',
  backgroundUnsupported: '当前浏览器无法处理背景图片。', backgroundStorage: '浏览器无法读取或保存背景图片。'
}

export type { MessageKey, Messages }

export function useMessages(): Messages {
  return usePreferences().language === 'zh-CN' ? chinese : english
}

export function message(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/gu, (match, key: string) => values[key] ?? match)
}
