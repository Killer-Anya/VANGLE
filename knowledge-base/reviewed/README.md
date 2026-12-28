# reviewed · 人工审核后条目

当前 **0 条 approved**。本目录不放未经人工审核的内容。

发布任何条目到此目录前必须：
1. 由指定审核者人工观看原视频相关时间段并记录审核人/日期/时间戳；
2. 把教练原观点与 VANGLE 推断/建议分开，核对示范/正误/适用条件；
3. 权利状态为 `Licensed` 或 `Original` 且有可追溯许可记录，或明确允许的公开元数据范围；
4. 更新 `reviewStatus=approved`、`rights`、`aiContextAllowed`（仅白名单条目可为 true）；若权利不明保持 `pending/Link Only`。

在以上完成前，`server/input.mjs#loadKnowledgeForAi()` 不加载任何条目；应用 `/app/library` 显示种子为“待人工审核 / Link Only”。未经许可不发布摘录、字幕或视频。
