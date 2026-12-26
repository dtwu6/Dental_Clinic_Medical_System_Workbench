# 测试

## 当前

- 后端自动化测试：`dental-server/src/test/java/.../DentalServerApplicationTests.java`（Spring Boot 上下文加载）。
- 接口冒烟脚本：`scripts/smoke-test.sh`（健康检查、管理员登录、快照）。
- 其余功能在开发过程中通过接口、浏览器手工操作与临时脚本验证，尚未全部沉淀为仓库内自动化用例。

## 后续计划

| 类型 | 位置 | 说明 |
| --- | --- | --- |
| 后端单元/接口测试 | `dental-server/src/test` | 当前仅上下文加载；后续补充登录/权限、预约状态机、病历归属、OSS 签名与校验 |
| 冒烟脚本 | `scripts/smoke-test.sh` | 健康检查、管理员登录、快照；已提供 |
| 浏览器回归 | `tests/` 或 `scripts/` | 三端登录、预约、病例编辑、影像上传/预览、CBCT 入口 |
| 演示数据 | `docs/测试与演示数据.md` | 合成账号与种子数据说明 |

测试与演示数据详见 [docs/测试与演示数据.md](../docs/测试与演示数据.md)。
