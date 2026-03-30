# 代码精简清单
生成时间: 2026-03-30

## 可立即删除

### 1. Mock数据 (services/mockData.ts)
- 45行测试数据，生产环境未使用
- 内容: MOCK_SCRIPT, MOCK_SHOTS
- 风险: 无

## 依赖评估

当前依赖7个生产包 + 4个开发包，均为必要依赖，无可移除项。

## 调试日志清理 (140处)

高频文件:
- services/ai/scriptService.ts: 38处
- services/ai/videoService.ts: 24处  
- services/ai/shotService.ts: 23处
- services/ai/visualService.ts: 16处

建议替换为: `import.meta.env.DEV && console.log(...)`

## 重复代码

| 文件1 | 文件2 | 建议 |
|-------|-------|------|
| qualityAssessmentService.ts | qualityAssessmentV2Service.ts | 合并统一版本 |
| ai/promptConstants.ts | promptTemplateService.ts | 整合提示词管理 |

## 文件体积优化

| 文件 | 行数 | 建议 |
|------|------|------|
| types.ts | ~1000+ | 按领域拆分 |
| services/ai/apiCore.ts | ~1000+ | 拆分为请求/解析/工具模块 |
| App.tsx | ~600+ | 提取路由配置 |

## TODO标记 (11处)

- services/mockData.ts: 清理测试数据
- services/aiService.ts: 接口更新
- components/StageScript/index.tsx: 性能优化

## ESLint建议

```json
{
  "no-console": ["warn", { "allow": ["error"] }],
  "no-unused-vars": "error",
  "no-duplicate-imports": "error"
}
```

## 总结

- 可删除代码: ~100行 (mock数据)
- 调试日志: 140处 (需条件控制)
- 依赖精简度: 100% (无需处理)
- 重复服务: 2组 (建议合并)
