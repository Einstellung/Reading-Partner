import { expect, test } from "bun:test";
import {
  classifyNonBodyChapters,
  filterContentChapters,
  isNonBodyChapterTitle,
  isSubstantiveMatterTitle,
} from "../../../src/reading/chapters/matter";
import type { OutlineItem } from "../../../src/fulltext/types";

test("classifies English and Chinese front/back matter headings accurately", () => {
  const skipped = [
    "Cover",
    "Cover Page",
    "Half Title",
    "Title Page",
    "Copyright",
    "Copyright Page",
    "Imprint",
    "Colophon",
    "Dedication",
    "Epigraph",
    "Praise for This Book",
    "Also by Adrian Woolfson",
    "Contents",
    "Table of Contents",
    "List of Figures",
    "Abbreviations",
    "Acknowledgements",
    "Acknowledgments",
    "Notes",
    "Endnotes",
    "Source Notes",
    "References",
    "Bibliography",
    "Further Reading",
    "Glossary",
    "Index",
    "Subject Index",
    "About the Author",
    "A Note on the Author",
    "A Note on the Type",
    "Credits",
    "Image Credits",
    "Permissions",
    "封面",
    "扉页",
    "版权页",
    "献词",
    "赞誉",
    "目录",
    "目錄",
    "致谢",
    "致謝",
    "注释",
    "尾注",
    "参考文献",
    "參考文獻",
    "延伸阅读",
    "术语表",
    "術語表",
    "词汇表",
    "索引",
    "作者简介",
    "作者簡介",
    "字体说明",
  ];
  for (const title of skipped) {
    expect(isNonBodyChapterTitle(title), title).toBe(true);
  }
});

test("keeps Preface, Foreword, Introduction, Prologue, Appendix, and numbered chapters", () => {
  const kept = [
    "Preface",
    "Foreword",
    "Introduction",
    "Prologue",
    "Epilogue",
    "Afterword",
    "Conclusion",
    "Appendix",
    "前言",
    "序言",
    "导言",
    "引言",
    "导论",
    "绪论",
    "尾声",
    "后记",
    "结语",
    "附录",
    "Chapter 1: Notes",
    "1: The Language of Life",
    "3: Index Funds",
    "第一章 参考文献与检索",
  ];
  for (const title of kept) {
    expect(isNonBodyChapterTitle(title), title).toBe(false);
  }
  expect(isSubstantiveMatterTitle("Preface")).toBe(true);
  expect(isSubstantiveMatterTitle("Introduction")).toBe(true);
  expect(isSubstantiveMatterTitle("Glossary")).toBe(false);
});

test("matches the full TOC of On the Future of Species", () => {
  const toc = [
    "Cover",
    "Contents",
    "Preface",
    "Introduction",
    "1: The Language of Life",
    "2: The Library of Species",
    "3: Constructing Synthetic Genomes",
    "4: The Accidental Species",
    "5: Biological Machines",
    "6: Rewriting Genomes",
    "7: The Generative Grammar of Life",
    "8: The Design of Species",
    "9: The End of Illness",
    "10: The Future of Species",
    "11: Authoring Human Genomes",
    "12: A Manifesto for Life",
    "Acknowledgements",
    "Bibliography",
    "Glossary",
    "Index",
    "A Note on the Author",
    "A Note on the Type",
  ].map((title, i) => ({ title, startPage: i * 10 + 1 }));

  const flags = classifyNonBodyChapters(toc);
  const kept = toc.filter((_, i) => !flags[i]).map((c) => c.title);
  const skipped = toc.filter((_, i) => flags[i]).map((c) => c.title);

  expect(kept).toEqual([
    "Preface",
    "Introduction",
    "1: The Language of Life",
    "2: The Library of Species",
    "3: Constructing Synthetic Genomes",
    "4: The Accidental Species",
    "5: Biological Machines",
    "6: Rewriting Genomes",
    "7: The Generative Grammar of Life",
    "8: The Design of Species",
    "9: The End of Illness",
    "10: The Future of Species",
    "11: Authoring Human Genomes",
    "12: A Manifesto for Life",
  ]);
  expect(skipped).toEqual([
    "Cover",
    "Contents",
    "Acknowledgements",
    "Bibliography",
    "Glossary",
    "Index",
    "A Note on the Author",
    "A Note on the Type",
  ]);
});

test("uses outline nonBody flags without overriding numbered or substantive chapters", () => {
  const chapters = [
    { title: "Back End List", startPage: 10 },
    { title: "Preface", startPage: 1 },
    { title: "Chapter 1: Opening", startPage: 2 },
    { title: "Main Argument", startPage: 5 },
  ];
  const outline: OutlineItem[] = [
    { title: "Back End List", page: 10, level: 0, nonBody: true },
    { title: "Preface", page: 1, level: 0, nonBody: true },
    { title: "Chapter 1: Opening", page: 2, level: 0, nonBody: true },
  ];

  expect(classifyNonBodyChapters(chapters, outline)).toEqual([true, false, false, false]);
});

test("safety rail keeps all chapters when every chapter looks non-body", () => {
  const chapters = [
    { title: "Cover", startPage: 1 },
    { title: "Index", startPage: 2 },
  ];
  expect(classifyNonBodyChapters(chapters)).toEqual([false, false]);
  expect(filterContentChapters(chapters)).toEqual(chapters);
});
