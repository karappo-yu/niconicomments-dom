import path from "node:path";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.setContent(
    '<div style="position:relative;width:1280px;height:720px"><canvas id="canvas" width="1920" height="1080" style="width:1280px;height:720px"></canvas></div>',
  );
  await page.addScriptTag({ path: path.resolve("dist/bundle.js") });
});

test("speed changes bridge through one frame-driven draw then return to CSS at the new speed", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const Engine = (
      window as typeof window & {
        NiconiComments: typeof import("@/main").default;
      }
    ).NiconiComments;
    const rows = [
      {
        id: 1,
        content: "HTML5",
        date: 1700000000,
        vpos: 0,
        mail: ["naka", "@20"],
      },
      {
        id: 2,
        content: "Flash",
        date: 1300000000,
        vpos: 0,
        mail: ["naka", "@20"],
      },
      {
        id: 3,
        content: "fixed",
        date: 1700000000,
        vpos: 0,
        mail: ["ue", "@20"],
      },
      {
        id: 4,
        content: "boost-born",
        date: 1700000000,
        vpos: 600,
        mail: ["naka", "@20"],
      },
      {
        id: 5,
        content: "normal-born",
        date: 1700000000,
        vpos: 1000,
        mail: ["naka", "@20"],
      },
      {
        id: 6,
        content: "owner",
        date: 1700000000,
        vpos: 0,
        mail: ["naka", "@20"],
        owner: true,
      },
    ].map((row) => ({
      date_usec: 0,
      owner: false,
      premium: false,
      user_id: row.id,
      layer: -1,
      is_my_post: false,
      ...row,
    }));
    const nc = new Engine(
      document.getElementById("canvas") as HTMLCanvasElement,
      rows,
      { format: "formatted", mode: "css" },
    );
    const internal = nc as unknown as {
      cssRenderer: {
        activeElements: Map<number, HTMLDivElement>;
        frameDrivenElements: Map<HTMLDivElement, { lastX: number }>;
        updateComments(
          comments: import("@/@types").IComment[],
          vpos: number,
          state: import("@/@types").FrameActiveState,
        ): void;
      };
      comments: import("@/@types").IComment[];
      ctx: {
        config: import("@/@types").BaseConfig;
        viewport: { width: number; offsetX: number };
      };
    };
    const frame = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    const find = (text: string) => {
      const element = [
        ...document.querySelectorAll<HTMLDivElement>("[data-dm-comment]"),
      ].find((element) => element.textContent === text);
      if (!element) throw new Error(`Missing fixture: ${text}`);
      return element;
    };
    const x = (element: HTMLDivElement) =>
      new DOMMatrix(getComputedStyle(element).transform).m41;
    const findComment = (text: string) => {
      const comment = internal.comments.find(
        (comment) => comment.content === text,
      );
      if (!comment) throw new Error(`Missing parsed fixture: ${text}`);
      return comment;
    };
    const horizontalSpeed = (comment: import("@/@types").IComment) => {
      const cfg = internal.ctx.config;
      return (
        ((cfg.commentDrawRange + comment.width * cfg.nakaCommentSpeedOffset) /
          (comment.long + 100)) *
        (comment.owner ? 1 : cfg.scrollSpeed)
      );
    };
    const expectedCurrentX = (
      comment: import("@/@types").IComment,
      vpos: number,
    ) =>
      internal.ctx.config.commentDrawPadding +
      internal.ctx.config.commentDrawRange -
      (vpos - comment.vpos + 100) * horizontalSpeed(comment) +
      internal.ctx.viewport.offsetX;
    const scrollAnimation = (element: HTMLDivElement) =>
      element
        .getAnimations()
        .find((animation) =>
          (animation as CSSAnimation).animationName?.startsWith("dm-scroll"),
        );
    const animationDuration = (animation: Animation | undefined) =>
      Number(animation?.effect?.getComputedTiming().duration ?? Number.NaN);

    nc.drawCanvas(100, true);
    await frame();
    const first = find("HTML5"),
      flash = find("Flash"),
      fixed = find("fixed"),
      owner = find("owner");
    const scrolling = [first, flash, owner];
    const original = scrolling.map((element) => {
      const animation = element.getAnimations()[0];
      if (!animation) throw new Error("Missing initial CSS animation");
      return {
        animation,
        duration: animationDuration(animation),
        style: element.style.animation,
      };
    });
    const originalAnimations = original.map((item) => item.animation);
    const originalStyles = original.map((item) => item.style);
    const fixedStyle = fixed.style.cssText;
    const normalInitially = !nc.needsContinuousCSSDraw();
    nc.setPlaybackSpeed(2);
    const deferred =
      scrolling.every(
        (element, index) => element.style.animation === originalStyles[index],
      ) &&
      originalAnimations.every(
        (animation) => animation.playState === "running",
      );
    const pendingQuery = nc.needsContinuousCSSDraw();
    const bridgeVpos = 100.125;
    nc.drawCanvas(bridgeVpos, true);
    const retired = originalAnimations.map((animation) => ({
      state: animation.playState,
      timeline: animation.timeline !== null,
    }));
    const frames = internal.cssRenderer.frameDrivenElements;
    const bridgeAllFramed = scrolling.every(
      (element) =>
        frames.has(element) &&
        element.style.animationName === "none" &&
        element.style.transform.includes("translateX"),
    );
    const bridgeFixedStable =
      fixed.style.cssText === fixedStyle && !frames.has(fixed);
    const firstComment = findComment("HTML5");
    const bridgeState = frames.get(first);
    if (!bridgeState) throw new Error("Missing bridge frame state");
    const expectedAtBridge = expectedCurrentX(firstComment, bridgeVpos);
    const logicalError = Math.abs(bridgeState.lastX - expectedAtBridge);
    const cssErrorAtBridge = Math.abs(
      x(first) - (expectedAtBridge * 720) / 1080,
    );
    const bridgeQuery = nc.needsContinuousCSSDraw();
    const returnVpos = 100.25;
    nc.drawCanvas(returnVpos, true);
    const returnMapEmpty = frames.size === 0;
    const returnQuery = nc.needsContinuousCSSDraw();
    const returnAllCss = scrolling.every(
      (element) =>
        element.style.animationName.startsWith("dm-scroll") &&
        element.style.transform === "" &&
        scrollAnimation(element)?.playState === "running",
    );
    const returnOriginErrors = scrolling.map((element, index) => {
      const text = ["HTML5", "Flash", "owner"][index] as string;
      const comment = findComment(text);
      return Math.abs(
        Number(element.style.getPropertyValue("--dm-from")) -
          expectedCurrentX(comment, returnVpos),
      );
    });
    const durationScaled = scrolling.map((element, index) => {
      const duration = animationDuration(scrollAnimation(element));
      const originalDuration = original[index]?.duration ?? Number.NaN;
      return (
        duration > originalDuration * 0.4 && duration < originalDuration * 0.55
      );
    });

    nc.drawCanvas(500.125, true);
    const boostBorn = find("boost-born");
    const boostBornCss =
      !frames.has(boostBorn) &&
      boostBorn.style.transform === "" &&
      scrollAnimation(boostBorn)?.playState === "running";

    nc.setPlaybackSpeed(1);
    const pendingBackQuery = nc.needsContinuousCSSDraw();
    nc.drawCanvas(500.25, true);
    const backFramed =
      frames.has(boostBorn) &&
      boostBorn.style.animationName === "none" &&
      boostBorn.style.transform.includes("translateX");
    nc.drawCanvas(500.5, true);
    await frame();
    const backReturned =
      frames.size === 0 &&
      boostBorn.style.animationName.startsWith("dm-scroll") &&
      boostBorn.style.transform === "" &&
      scrollAnimation(boostBorn)?.playState === "running" &&
      !nc.needsContinuousCSSDraw();
    nc.drawCanvas(900.125, true);
    await frame();
    const normalBorn = find("normal-born");
    const normalNewCss =
      !frames.has(normalBorn) &&
      normalBorn.style.transform === "" &&
      scrollAnimation(normalBorn)?.playState === "running";

    const beforePaused = x(normalBorn);
    nc.pauseCSS();
    await frame();
    const pausedError = Math.abs(x(normalBorn) - beforePaused);
    nc.resumeCSS();

    nc.clear();
    const drained =
      !nc.needsContinuousCSSDraw() &&
      frames.size === 0 &&
      internal.cssRenderer.activeElements.size === 0 &&
      !document.querySelector("[data-dm-comment]");
    return {
      normalInitially,
      deferred,
      pendingQuery,
      retired,
      bridgeAllFramed,
      bridgeFixedStable,
      logicalError,
      cssErrorAtBridge,
      bridgeQuery,
      returnMapEmpty,
      returnQuery,
      returnAllCss,
      returnOriginErrors,
      durationScaled,
      boostBornCss,
      pendingBackQuery,
      backFramed,
      backReturned,
      normalNewCss,
      pausedError,
      drained,
    };
  });
  expect(result.normalInitially).toBe(true);
  expect(result.deferred).toBe(true);
  expect(result.pendingQuery).toBe(true);
  expect(result.retired).toEqual([
    { state: "idle", timeline: false },
    { state: "idle", timeline: false },
    { state: "idle", timeline: false },
  ]);
  expect(result.bridgeAllFramed).toBe(true);
  expect(result.bridgeFixedStable).toBe(true);
  expect(result.logicalError).toBeLessThan(1e-8);
  expect(result.cssErrorAtBridge).toBeLessThan(0.01);
  expect(result.bridgeQuery).toBe(true);
  expect(result.returnMapEmpty).toBe(true);
  expect(result.returnQuery).toBe(false);
  expect(result.returnAllCss).toBe(true);
  for (const error of result.returnOriginErrors) {
    expect(error).toBeLessThan(1e-6);
  }
  expect(result.durationScaled).toEqual([true, true, true]);
  expect(result.boostBornCss).toBe(true);
  expect(result.pendingBackQuery).toBe(true);
  expect(result.backFramed).toBe(true);
  expect(result.backReturned).toBe(true);
  expect(result.normalNewCss).toBe(true);
  expect(result.pausedError).toBeLessThan(0.5);
  expect(result.drained).toBe(true);
});

test("non-1x CSS comments follow Canvas coordinates, reverse, limits and pooling", async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const Engine = (
      window as typeof window & {
        NiconiComments: typeof import("@/main").default;
      }
    ).NiconiComments;
    const rows = [
      {
        id: 1,
        vpos: 0,
        content: "motion",
        date: 1700000000,
        date_usec: 0,
        owner: false,
        premium: false,
        mail: ["naka", "@20"],
        user_id: 1,
        layer: -1,
        is_my_post: false,
      },
    ];
    const nc = new Engine(
      document.getElementById("canvas") as HTMLCanvasElement,
      rows,
      { format: "formatted", mode: "css" },
    );
    const internal = nc as unknown as {
      cssRenderer: {
        activeElements: Map<number, HTMLDivElement>;
        frameDrivenElements: Map<HTMLDivElement, { lastX: number }>;
        updateComments(
          comments: import("@/@types").IComment[],
          vpos: number,
          state: import("@/@types").FrameActiveState,
        ): void;
      };
      comments: import("@/@types").IComment[];
      ctx: {
        config: import("@/@types").BaseConfig;
        viewport: { width: number; offsetX: number };
      };
    };
    const state = {
      banActive: false,
      reverseActiveOwner: false,
      reverseActiveViewer: false,
    };
    nc.setPlaybackSpeed(0.5);
    nc.drawCanvas(100, true);
    const element = document.querySelector<HTMLDivElement>("[data-dm-comment]"),
      comment = internal.comments[0];
    if (!element || !comment) throw new Error("Missing motion fixture");
    const cfg = internal.ctx.config;
    const frames = internal.cssRenderer.frameDrivenElements;
    const initialCss =
      !frames.has(element) &&
      element.style.animationName.startsWith("dm-scroll") &&
      element.style.transform === "" &&
      !nc.needsContinuousCSSDraw();
    const expected =
      cfg.commentDrawPadding +
      cfg.commentDrawRange -
      (((100 - comment.vpos + 100) *
        (cfg.commentDrawRange + comment.width * cfg.nakaCommentSpeedOffset)) /
        (comment.long + 100)) *
        cfg.scrollSpeed +
      internal.ctx.viewport.offsetX;
    const xError = Math.abs(
      Number(element.style.getPropertyValue("--dm-from")) - expected,
    );
    internal.cssRenderer.updateComments([comment], 100, {
      ...state,
      reverseActiveViewer: true,
    });
    const reverseError = Math.abs(
      Number(element.style.getPropertyValue("--dm-from")) -
        (internal.ctx.viewport.width - comment.width - expected),
    );
    nc.setScrollSpeed(0.5);
    nc.drawCanvas(200, true);
    const relayoutCss =
      element.style.animationName.startsWith("dm-scroll") &&
      element.style.transform === "" &&
      !frames.has(element) &&
      !nc.needsContinuousCSSDraw();
    cfg.commentLimit = 0;
    nc.drawCanvas(200, true);
    const limited =
      frames.size === 0 &&
      internal.cssRenderer.activeElements.size === 0 &&
      !document.querySelector("[data-dm-comment]");
    cfg.commentLimit = undefined;
    nc.setPlaybackSpeed(1);
    nc.drawCanvas(200, true);
    const pooled = document.querySelector<HTMLDivElement>("[data-dm-comment]");
    if (!pooled) throw new Error("Missing reused fixture");
    const poolClean =
      pooled === element &&
      pooled.style.transform === "" &&
      pooled.style.animationName.startsWith("dm-scroll") &&
      !nc.needsContinuousCSSDraw();
    nc.destroy();
    return {
      initialCss,
      xError,
      reverseError,
      relayoutCss,
      limited,
      poolClean,
    };
  });
  expect(result.initialCss).toBe(true);
  expect(result.xError).toBeLessThan(1e-8);
  expect(result.reverseError).toBeLessThan(1e-8);
  expect(result.relayoutCss).toBe(true);
  expect(result.limited).toBe(true);
  expect(result.poolClean).toBe(true);
});

test("normal 1x uses the same CSS animation without per-frame style mutations or animation queries", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const Engine = (
      window as typeof window & {
        NiconiComments: typeof import("@/main").default;
      }
    ).NiconiComments;
    const nc = new Engine(
      document.getElementById("canvas") as HTMLCanvasElement,
      [
        {
          id: 1,
          vpos: 0,
          content: "normal",
          date: 1700000000,
          date_usec: 0,
          owner: false,
          premium: false,
          mail: ["naka", "@20"],
          user_id: 1,
          layer: -1,
          is_my_post: false,
        },
      ],
      { format: "formatted", mode: "css" },
    );
    nc.drawCanvas(100, true);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const element = document.querySelector<HTMLDivElement>("[data-dm-comment]");
    if (!element) throw new Error("Missing normal CSS fixture");
    const style = element.style.cssText,
      animation = element.getAnimations()[0];
    let mutations = 0,
      reads = 0;
    const observer = new MutationObserver(
      (records) => (mutations += records.length),
    );
    observer.observe(element, { attributes: true, attributeFilter: ["style"] });
    const getAnimations = Element.prototype.getAnimations;
    Element.prototype.getAnimations = function (...args) {
      reads++;
      return getAnimations.apply(this, args);
    };
    const skippedSameVpos = nc.drawCanvas(100) === false;
    for (let index = 1; index <= 30; index++) {
      nc.setPlaybackSpeed(1);
      nc.drawCanvas(100 + index * 0.125);
    }
    await Promise.resolve();
    observer.disconnect();
    Element.prototype.getAnimations = getAnimations;
    const same =
      element.style.cssText === style &&
      element.getAnimations()[0] === animation;
    const query = nc.needsContinuousCSSDraw();
    nc.destroy();
    return { mutations, reads, skippedSameVpos, same, query };
  });
  expect(result.mutations).toBe(0);
  expect(result.reads).toBe(0);
  expect(result.skippedSameVpos).toBe(true);
  expect(result.same).toBe(true);
  expect(result.query).toBe(false);
});
