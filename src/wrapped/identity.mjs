export const names = {
  OPEN: ["记录进行中", "Just Getting Started"],
  WRMS: ["一人公司", "One-Person Company"],
  WRMB: ["多项目指挥官", "Project Lead"],
  WRAS: ["AI 项目经理", "AI Project Manager"],
  WRAB: ["冲刺队长", "Sprint Lead"],
  WSMS: ["AI 混搭派", "Tool Mixer"],
  WSMB: ["新工具尝鲜派", "Tool Explorer"],
  WSAS: ["多项目长跑选手", "Project Regular"],
  WSAB: ["多项目冲刺派", "Project Sprinter"],
  FRMS: ["AI 小队长", "Team Captain"],
  FRMB: ["组队攻坚派", "Task Force Lead"],
  FRAS: ["长期带队派", "Steady Team Lead"],
  FRAB: ["任务分解高手", "Task Planner"],
  FSMS: ["工具研究派", "Tool Enthusiast"],
  FSMB: ["多工具实战派", "Tool Switcher"],
  FSAS: ["长期主义者", "Long-Term Builder"],
  FSAB: ["专注冲刺派", "Focused Sprinter"]
};

const badges = {
  century: ["百日唱片", "有用量记录的天数", "Hundred Club", "Active days"],
  streak: ["不间断放映", "连续活跃天数", "Long Play", "Consecutive active days"],
  dawn: ["零点电台", "凌晨 0 至 5 点有会话记录的天数", "After Hours", "Days with sessions starting before 05:00"],
  parallel: ["平行宇宙", "单日最多活跃项目数", "Multiverse", "Most projects in a day"],
  comeback: ["失而复得", "同一项目两次记录之间的空白天数", "B Side", "Longest gap between project sightings"],
  orbit: ["长线主义者", "同一项目首末记录跨度（天）", "Long Orbit", "Longest project span in days"],
  ensemble: ["幕后指挥家", "出现子任务的天数", "Conductor", "Days with child sessions"],
  mix: ["三重奏", "至少三种工具同日出现的天数", "Trio", "Days with three or more tools"],
  quartet: ["四重奏", "至少四种工具同日出现的天数", "Quartet", "Days with four or more tools"],
  billion: ["百亿俱乐部", "累计用量（十亿 Token）", "Ten Billion", "Whole billions of tokens"],
  regular: ["常驻片场", "活跃至少 3 天的项目数", "Regular Rotation", "Projects active on at least 3 days"],
  seasons: ["四季留声", "至少活跃 15 天的季度数", "Four Seasons", "Quarters with 15+ active days"],
  focus: ["六十日工坊", "单一项目最多活跃天数", "Studio Residency", "Most active days in one project"]
};

export function badgeLabel(id, zh) {
  return badges[id].slice(zh ? 0 : 2, zh ? 2 : 4);
}

export function personality(code, zh) {
  const name = names[code][zh ? 0 : 1];
  if (code === "OPEN") return { name, line: zh
    ? "这张唱片还在录制。至少有 7 个活跃日和 10 段本地会话后，再来听听你的节奏。"
    : "Still recording. A type needs at least 7 active days and 10 local sessions." };
  const [w, r, m, s] = code;
  if (code === "WRMS") return { name, line: zh
    ? "一个人管着不少项目，常常在同一天用上好几种 AI，还会拆出子任务分头做。"
    : "You juggle projects, use different tools on the same day and delegate parts of the work." };
  const line = zh
    ? (w === "W" ? "你经常回到十个以上的项目，" : "你反复投入的项目比较集中，") +
      (r === "R" ? "子任务是你的常用帮手。" : "较少用到子任务。") +
      (m === "M" ? "你常在同一天用到几种工具，" : "你很少在同一天换工具，") +
      (s === "S" ? "还连续用了至少三周。" : "活跃期通常短于三周。")
    : (w === "W" ? "Many projects in rotation. " : "A smaller set of regular projects. ") +
      (r === "R" ? "Frequent handoffs, " : "Fewer handoffs, ") +
      (m === "M" ? "a mix of tools " : "mostly one tool per day ") +
      (s === "S" ? "and a long continuous run." : "and shorter runs.");
  return { name, line };
}
