// Letters in the voice generated text falls into, each with a rewrite a person would send instead.
export const GENERATED_LETTERS: readonly { generated: string; rewrite: string }[] = [
  {
    generated:
      "Dear Hiring Manager, I am writing to express my interest in the Backend Engineer role. As a passionate, results-driven engineer, I have leveraged Node.js and PostgreSQL to deliver robust, seamless systems. I am confident I would be a valuable asset to your team. I look forward to hearing from you.",
    rewrite:
      "Dear Hiring Manager, I build payment services in Node.js and PostgreSQL. At Delta Commerce I moved checkout to a queue and failed orders fell from 2% to 0.3%. Your posting asks for someone to own billing, which is the work I did there for three years. I can start in March.",
  },
  {
    generated:
      "In today's fast-paced world, data is more crucial than ever. My journey in analytics has been a testament to my meticulous attention to detail. Moreover, I thrive in dynamic teams, fostering collaboration and driving impact. This role is not just a job, but a chance to grow!",
    rewrite:
      "I have spent five years building sales reports for retail chains. Last year I rewrote our weekly forecast in dbt, and it now runs in ten minutes instead of two hours. I would like to do the same for your stores in Riyadh.",
  },
  {
    generated:
      "I came across your posting and was thrilled. I am excited to apply for the Frontend Engineer position — it is the perfect fit for my skills. I have spearheaded multiple projects, showcasing my ability to embark on new challenges. Thank you for your time and consideration.",
    rewrite:
      "I saw your Frontend Engineer opening on Wuzzuf. I built the design system that four teams at Nilewave use, in React and TypeScript, and I wrote its accessibility tests. I am in Cairo and can work your hours.",
  },
  {
    generated:
      "لا يخفى على أحد أن التقنية تتطور بسرعة. في عالم اليوم أعمل بكل شغف على بناء أنظمة متكاملة، وتجدر الإشارة إلى خبرتي الطويلة.",
    rewrite:
      "أعمل مهندس برمجيات منذ ست سنوات. نقلت نظام الفواتير في شركتي إلى خوادم جديدة دون توقف، وأريد أن أعمل على أنظمة الدفع لديكم.",
  },
];
