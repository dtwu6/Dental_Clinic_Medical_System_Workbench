package com.cosine.dental.biz.ai;

import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * 会员端话题守卫：只放行口腔/就诊相关问题，其余直接返回固定话术（不调用大模型）。
 * <p>同时用于净化 agent 回复中的技术性/无关内容。</p>
 */
@Service
public class AiGuard {

    /** 允许的主题词（命中任一即放行） */
    private static final List<String> ALLOW = List.of(
            "牙", "口腔", "诊所", "就诊", "挂号", "预约", "改期", "取消", "复诊",
            "洗牙", "洁牙", "喷砂", "抛光", "补牙", "充填", "根管", "拔牙", "智齿",
            "种植", "正畸", "矫正", "牙套", "隐形", "贴面", "全瓷", "冠", "义齿",
            "涂氟", "窝沟", "儿童", "孩子", "小孩", "几岁",
            "医生", "科室", "专家", "主任", "医师",
            "价格", "多少钱", "费用", "收费", "报价", "医保", "报销", "发票",
            "地址", "在哪", "位置", "导航", "停车", "怎么走",
            "营业", "几点", "开门", "关门", "上班", "休息", "周末", "周日", "节假日",
            "电话", "联系", "拨打",
            "疼", "痛", "肿", "出血", "过敏", "麻药",
            "优惠", "活动", "套餐", "团购", "分期", "会员卡", "医保卡", "拍片", "X光", "CT",
            "检查", "挂号费", "复诊", "洁牙卡", "能刷", "可以刷",
            "你好", "您好", "在吗", "谢谢", "hello", "hi");

    /** 回复中出现这些词，说明跑题或泄露内部信息 */
    private static final List<String> BLOCK = List.of(
            "workbuddy", "agent", "模型", "deepseek", "gpt", "prompt", "token",
            "MEMORY.md", "Source:", "config", "配置", "索引", "index metadata",
            "workspace", "工作区", "会话", "session", "插件", "plugin", "日志", "log");

    @Value("${app.ai.kb-miss:这个问题我这边没有准确信息，请致电 022-1234 5678 咨询前台。}")
    private String miss;

    /** 是否允许发给 agent */
    public boolean allowQuestion(String q) {
        if (q == null || q.isBlank()) {
            return false;
        }
        String text = q.toLowerCase();
        for (String k : ALLOW) {
            if (text.contains(k.toLowerCase())) {
                return true;
            }
        }
        return false;
    }

    /** 回复是否需要替换（跑题/技术信息泄露） */
    public boolean shouldSanitize(String reply) {
        if (reply == null || reply.isBlank()) {
            return true;
        }
        String text = reply.toLowerCase();
        for (String k : BLOCK) {
            if (text.contains(k.toLowerCase())) {
                return true;
            }
        }
        return false;
    }

    public String missText() {
        return miss;
    }
}
