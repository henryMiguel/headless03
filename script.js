const WIKI_URL = "https://frictiondesign.fba.up.pt/mediawiki/api.php";
const BASE_URL = "https://frictiondesign.fba.up.pt";

// 1. Decide what to show based on the URL (SPA behavior)
const urlParams = new URLSearchParams(window.location.search);
const PAGE_NAME = urlParams.get("page");
const siteHeader = document.querySelector(".site-header");

if (PAGE_NAME) {
  // URL has "?page=X", hide table, show article
  if (siteHeader) 
  document.body.classList.add("is-article");
  document.getElementById("home-view").style.display = "none";
  document.getElementById("article-view").style.display = "block";
  fetchArticle(PAGE_NAME);
} else {
  // No page in URL, show the home page table
  if (siteHeader) siteHeader.style.display = "flex";
  document.body.classList.remove("is-article");
  document.getElementById("home-view").style.display = "grid";
  document.getElementById("article-view").style.display = "none";
  fetchPatternList();
}

// 2. FETCH THE LIST OF PATTERNS & METADATA
let allPatterns = [];
const selectedGroups = new Set();
const selectedIntentions = new Set();

function extractTemplateField(wikitext, fieldName) {
  if (!wikitext) return "";
  const regex = new RegExp(`(?:^|\\n)\\|\\s*${fieldName}\\s*=\\s*([^\\n|}]*)`, "i");
  const match = wikitext.match(regex);
  if (!match) return "";
  // Unwrap any [[Wiki Link|Label]] or [[Wiki Link]] syntax
  return match[1].replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1").trim();
}

function extractRelatedPatterns(wikitext) {
  if (!wikitext) return [];
  const related = new Set();

  // Extract [[Target]] / [[Target|Label]] entries from |Related_Display=
  const displayMatch = wikitext.match(/(?:^|\n)\|\s*Related_Display\s*=\s*([^\n|}]*)/i);
  if (displayMatch) {
    const linkMatches = displayMatch[1].matchAll(/\[\[([^|\]]+)(?:\|[^\]]+)?\]\]/g);
    for (const m of linkMatches) {
      const target = m[1].trim();
      if (target && target.toUpperCase() !== "TBD") related.add(target);
    }
  }

  // Also check |Rel1= .. |Rel4= (or higher) fields
  const relMatches = wikitext.matchAll(/(?:^|\n)\|\s*Rel\d+\s*=\s*([^\n|}]*)/gi);
  for (const m of relMatches) {
    const target = m[1].replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1").trim();
    if (target && target.toUpperCase() !== "TBD") related.add(target);
  }

  return Array.from(related);
}

// --- FLOATING SUMMARY TOOLTIP ---
const summaryTooltip = document.getElementById("summary-tooltip");
const hoverCapableQuery = window.matchMedia("(hover: hover)");

function positionSummaryTooltip(event) {
  if (!summaryTooltip) return;
  const offset = 16;
  const pad = 12;
  const rect = summaryTooltip.getBoundingClientRect();

  let x = event.clientX + offset;
  let y = event.clientY + offset;

  if (x + rect.width + pad > window.innerWidth) {
    x = Math.max(pad, event.clientX - rect.width - offset);
  }
  if (y + rect.height + pad > window.innerHeight) {
    y = Math.max(pad, event.clientY - rect.height - offset);
  }

  summaryTooltip.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

function showSummaryTooltip(event, summaryText) {
  if (!summaryTooltip || !summaryText || !hoverCapableQuery.matches) return;
  summaryTooltip.textContent = summaryText;
  summaryTooltip.classList.add("visible");
  summaryTooltip.setAttribute("aria-hidden", "false");
  positionSummaryTooltip(event);
}

function hideSummaryTooltip() {
  if (!summaryTooltip) return;
  summaryTooltip.classList.remove("visible");
  summaryTooltip.setAttribute("aria-hidden", "true");
}

function attachSummaryTooltip(el, summaryText) {
  if (!el || !summaryText) return;
  el.addEventListener("mouseenter", (e) => showSummaryTooltip(e, summaryText));
  el.addEventListener("mousemove", positionSummaryTooltip);
  el.addEventListener("mouseleave", hideSummaryTooltip);
}

async function fetchPatternList() {
  const tbody = document.getElementById("table-body");
  const pagesById = new Map();
  let continueParams = {};

  try {
    do {
      const params = new URLSearchParams({
        action: "query",
        generator: "categorymembers",
        gcmtitle: "Category:Pattern",
        gcmlimit: 50,
        prop: "revisions",
        rvprop: "content",
        rvslots: "main",
        format: "json",
        origin: "*",
        ...continueParams,
      });

      const response = await fetch(`${WIKI_URL}?${params}`);
      const data = await response.json();

      const batchPages = data.query?.pages ? Object.values(data.query.pages) : [];
      batchPages.forEach((page) => {
        const existing = pagesById.get(page.pageid) || page;
        if (page.revisions) existing.revisions = page.revisions;
        pagesById.set(page.pageid, existing);
      });

      continueParams = data.continue || null;
    } while (continueParams);

    allPatterns = Array.from(pagesById.values())
      .map((page) => {
        const wikitext = page.revisions?.[0]?.slots?.main?.["*"] || "";
        return {
          title: page.title,
          group: extractTemplateField(wikitext, "Group"),
          intention: extractTemplateField(wikitext, "Intention"),
          summary: extractTemplateField(wikitext, "Summary"),
          related: extractRelatedPatterns(wikitext),
        };
      })
      .sort((a, b) => a.title.localeCompare(b.title));

    if (allPatterns.length === 0) {
      tbody.innerHTML = `<tr><td colspan="3">No patterns found. Make sure pages are tagged with [[Category:Pattern]]</td></tr>`;
      return;
    }

    renderFilterButtons(allPatterns);
    applyFilters();
  } catch (error) {
    console.error("Error fetching pattern list:", error);
    tbody.innerHTML = `<tr><td colspan="3">Failed to load patterns.</td></tr>`;
  }
}

function populateFilterContainer(containerId, values, selectedSet) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = "";

  values.forEach((value) => {
    const btn = document.createElement("button");
    btn.textContent = value;
    if (selectedSet.has(value)) btn.classList.add("blue-btn");

    btn.addEventListener("click", () => {
      if (selectedSet.has(value)) {
        selectedSet.delete(value);
        btn.classList.remove("blue-btn");
      } else {
        selectedSet.add(value);
        btn.classList.add("blue-btn");
      }
      applyFilters();
    });

    container.appendChild(btn);
  });
}

function renderFilterButtons(patterns) {
  const groups = [...new Set(patterns.map((p) => p.group).filter(Boolean))].sort();
  const intentions = [...new Set(patterns.map((p) => p.intention).filter(Boolean))].sort();

  populateFilterContainer("group-filters", groups, selectedGroups);
  populateFilterContainer("intention-filters", intentions, selectedIntentions);
}

function renderPatternTable(patterns) {
  const tbody = document.getElementById("table-body");
  tbody.innerHTML = "";

  if (patterns.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" style="color: #999;">No patterns match the selected filters.</td></tr>`;
    return;
  }

  patterns.forEach((page) => {
    const row = document.createElement("tr");

    const titleCell = document.createElement("td");
    const link = document.createElement("a");
    link.href = `index.html?page=${encodeURIComponent(page.title)}`;
    link.className = "pattern-link";
    link.textContent = page.title;
    titleCell.appendChild(link);

    const groupCell = document.createElement("td");
    groupCell.textContent = page.group || "—";

    const intentionCell = document.createElement("td");
    intentionCell.textContent = page.intention || "—";

    row.append(titleCell, groupCell, intentionCell);
    attachSummaryTooltip(link, page.summary);
    tbody.appendChild(row);
  });
}

function applyFilters() {
  hideSummaryTooltip();
  const filtered = allPatterns.filter((p) => {
    const matchesGroup = selectedGroups.size === 0 || selectedGroups.has(p.group);
    const matchesIntention =
      selectedIntentions.size === 0 || selectedIntentions.has(p.intention);
    return matchesGroup && matchesIntention;
  });

  renderPatternTable(filtered);
  if (!mobileQuery.matches) {
    renderRhizome(filtered);
  }
}

// 3. FETCH A SPECIFIC ARTICLE
async function fetchArticle(title) {
  const params = new URLSearchParams({
    action: "parse",
    page: title,
    format: "json",
    origin: "*",
    disableeditsection: true,
    disablelimitreport: true
    // disabletoc: true,
  });

  try {
    const response = await fetch(`${WIKI_URL}?${params}`);
    const data = await response.json();

    if (data.error) {
      document.getElementById("content").innerHTML =
        `<p style="color:red">Error: ${data.error.info}</p>`;
      return;
    }

    document.getElementById("page-title").innerText = data.parse.title;

    // 1. THE FIX: Update the variable to target the new ID
    const contentDiv = document.getElementById("article-content");
    contentDiv.innerHTML = data.parse.text["*"];

    // Indent elements under h3 subheadings until the next h2
    const parserRoot = contentDiv.querySelector(".mw-parser-output") || contentDiv;
    let underH3 = false;
    Array.from(parserRoot.children).forEach((el) => {
      if (el.matches("h2, .mw-heading2")) {
        underH3 = false;
      } else if (el.matches("h3, .mw-heading3")) {
        underH3 = true;
      } else if (underH3) {
        el.classList.add("under-h3");
      }
    });

    // FIND AND STYLE THE SUMMARY ---
    const paragraphs = contentDiv.querySelectorAll("p");
    for (let p of paragraphs) {
      if (p.textContent.trim().startsWith("Summary:")) {
        p.classList.add("wiki-summary");
      }
    }

    // // 2. EXTRACT THE TABLE OF CONTENTS
    // const tocElement = contentDiv.querySelector(".toc"); // Grabs TOC from the new text box
    // const articleSidebar = document.getElementById("article-sidebar");

    // // Clear any old TOC from a previous article
    // articleSidebar.innerHTML = "";

    // if (tocElement) {
    //   // Move it into the sidebar!
    //   articleSidebar.appendChild(tocElement);
    // }

    // 2. BUILD THE TABLE OF CONTENTS
    const articleSidebar = document.getElementById("article-sidebar");

    // Clear any old TOC from a previous article
    articleSidebar.innerHTML = "";

    const headings = contentDiv.querySelectorAll(".fd-h2");
    const wikiToc = contentDiv.querySelector(".toc"); // pages with normal wiki headings

    if (headings.length) {
      const toc = document.createElement("nav");
      toc.className = "toc";
      const list = document.createElement("ol");
      headings.forEach((heading) => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.className = "toctext";
        link.href = `#${heading.id}`;
        link.textContent = heading.textContent;
        item.appendChild(link);
        list.appendChild(item);
      });
      toc.appendChild(list);
      articleSidebar.appendChild(toc);
    } else if (wikiToc) {
      // Move it into the sidebar
      articleSidebar.appendChild(wikiToc);
    }


    // Fix Images
    contentDiv.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src");
      if (src && src.startsWith("/")) img.setAttribute("src", BASE_URL + src);

      const srcset = img.getAttribute("srcset");
      if (srcset) {
        img.setAttribute(
          "srcset",
          srcset
            .split(",")
            .map((s) => {
              const [url, descriptor] = s.trim().split(" ");
              return `${BASE_URL + url} ${descriptor || ""}`;
            })
            .join(", "),
        );
      }
    });

    // Fix Links so they stay in the SPA Router
    contentDiv.querySelectorAll("a").forEach((link) => {
      const href = link.getAttribute("href");
      if (href && href.includes("/mediawiki/index.php/")) {
        const linkTitle = href.split("/").pop();
        link.setAttribute("href", `index.html?page=${linkTitle}`);
      }
    });
  } catch (error) {
    console.error("Error fetching article:", error);
    document.getElementById("content").innerText = "Failed to load content.";
  }
}

// --- VIEW TOGGLE LOGIC ---
const btnRhizome = document.getElementById("btn-rhizome");
const btnList = document.getElementById("btn-list");
const rhizomeCanvas = document.getElementById("rhizome-canvas");
const patternTable = document.getElementById("pattern-table");
const mobileQuery = window.matchMedia("(max-width: 767px)");

function showListView() {
  hideSummaryTooltip();
  btnList.classList.add("blue-btn");
  btnList.classList.remove("active");
  btnRhizome.classList.add("active");
  btnRhizome.classList.remove("blue-btn");

  rhizomeCanvas.style.display = "none";
  document.getElementById("rhizome-controls").style.display = "none";
  patternTable.style.display = "table";
}

function showRhizomeView() {
  if (mobileQuery.matches) {
    showListView();
    return;
  }
  hideSummaryTooltip();
  btnRhizome.classList.add("blue-btn");
  btnRhizome.classList.remove("active");
  btnList.classList.add("active");
  btnList.classList.remove("blue-btn");

  patternTable.style.display = "none";
  rhizomeCanvas.style.display = "block";
  document.getElementById("rhizome-controls").style.display = "flex";
}

btnList.addEventListener("click", showListView);
btnRhizome.addEventListener("click", showRhizomeView);

// Ensure mobile always defaults to List view when resizing down
mobileQuery.addEventListener("change", (e) => {
  if (e.matches) showListView();
});

if (mobileQuery.matches) {
  showListView();
}

// Mobile filter sidebar collapse toggle
const sidebarEl = document.querySelector(".sidebar");
const toggleFiltersBtn = document.getElementById("toggle-filters-btn");

if (sidebarEl && toggleFiltersBtn) {
  toggleFiltersBtn.addEventListener("click", () => {
    const isCollapsed = sidebarEl.classList.toggle("is-collapsed");
    toggleFiltersBtn.textContent = isCollapsed ? "[+]" : "[-]";
    toggleFiltersBtn.setAttribute("aria-expanded", String(!isCollapsed));
  });
}

// --- D3 RHIZOME GRAPH LOGIC ---
function bindRhizomeControl(buttonId, onClick) {
  const btn = document.getElementById(buttonId);
  if (!btn) return;
  const freshBtn = btn.cloneNode(true);
  btn.parentNode.replaceChild(freshBtn, btn);
  freshBtn.addEventListener("click", onClick);
}

function renderRhizome(pages) {
  // 1. Setup nodes and real Related Pattern connections
  const filteredPages = pages.filter((p) => p.title !== "Main_Page");
  const nodes = filteredPages.map((p) => ({ id: p.title, summary: p.summary || "" }));
  const nodeLookup = new Map(nodes.map((n) => [n.id.toLowerCase(), n.id]));
  const seenEdges = new Set();
  const links = [];

  filteredPages.forEach((p) => {
    (p.related || []).forEach((relTitle) => {
      const targetId = nodeLookup.get(relTitle.toLowerCase());
      if (!targetId || targetId === p.title) return;
      const edgeKey = [p.title, targetId].sort().join("::");
      if (seenEdges.has(edgeKey)) return;
      seenEdges.add(edgeKey);
      links.push({ source: p.title, target: targetId });
    });
  });

  // 2. Clear out any old graph
  document.getElementById("rhizome-canvas").innerHTML = "";

  // 3. Setup the D3 SVG Canvas (responsive viewBox so tablet widths never overflow)
  const width = 950;
  const height = 700;
  const svg = d3
    .select("#rhizome-canvas")
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .style("width", "100%")
    .style("height", "auto")
    .style("display", "block")
    .style("cursor", "grab"); // Gives the user a hint they can drag the background

  // --- ZOOM ---
  // 3a. Create a "Master Group" that holds everything
  const mainGroup = svg.append("g");

  // 3b. Define the Zoom behavior (Min zoom 0.25x, Max zoom 4x)
  const zoom = d3
    .zoom()
    .scaleExtent([0.25, 4])
    .on("zoom", (event) => {
      // When the user scrolls or drags, apply the math to the Master Group
      mainGroup.attr("transform", event.transform);
    });

  // 3c. Turn on the zoom for the whole SVG canvas
  svg.call(zoom);
  // --------------------------

  // 4. Setup the Physics Engine
  const simulation = d3
    .forceSimulation(nodes)
    .force(
      "link",
      d3
        .forceLink(links)
        .id((d3) => d3.id)
        .distance(150),
    )
    .force("charge", d3.forceManyBody().strength(-300))
    .force("center", d3.forceCenter(width / 2, height / 2))
    .force("collide", d3.forceCollide().radius(40));

  // 5. Draw the lines (Links)
  const link = mainGroup
    .append("g")
    .selectAll("line")
    .data(links)
    .join("line")
    .attr("class", "rhizome-link");

  // 6. Draw the text (Nodes)
  const node = mainGroup
    .append("g") // Group to hold all nodes
    .selectAll("foreignObject")
    .data(nodes)
    .join("foreignObject")
    .attr("width", 200) // node width
    .attr("height", 60) // node height
    .call(drag(simulation));

  // 6a. Put standard HTML in foreignObject
  node
    .append("xhtml:div")
    .style("display", "flex")
    .style("justify-content", "center")
    .style("align-items", "center")
    .style("width", "100%")
    .style("height", "100%")
    .append("xhtml:span") // This is what we style in CSS!
    .attr("class", "node-text")
    .text((d) => d.id)
    .on("mouseenter", (event, d) => showSummaryTooltip(event, d.summary))
    .on("mousemove", (event) => positionSummaryTooltip(event))
    .on("mouseleave", hideSummaryTooltip)
    .on("click", (event, d) => {
      window.location.href = `index.html?page=${encodeURIComponent(d.id)}`;
    });

  // 7. Make it move on every "tick" of the physics engine
  simulation.on("tick", () => {
    link
      .attr("x1", (d) => d.source.x)
      .attr("y1", (d) => d.source.y)
      .attr("x2", (d) => d.target.x)
      .attr("y2", (d) => d.target.y);
    node
      .attr("x", (d) => d.x - 100) // Center text slightly
      .attr("y", (d) => d.y - 30); // Center text slightly
  });

  // --- ZOOM & FIT BUTTON CONTROLS ---
  bindRhizomeControl("zoom-in-button", () => {
    svg.transition().duration(250).call(zoom.scaleBy, 1.3);
  });

  bindRhizomeControl("zoom-out-button", () => {
    svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.3);
  });

  bindRhizomeControl("fit-button", () => {
    if (nodes.length === 0) return;

    // 1. Find the outer edges of graph
    const padding = 40;
    const minX = d3.min(nodes, (d) => d.x) - 100 - padding;
    const maxX = d3.max(nodes, (d) => d.x) + 100 + padding;
    const minY = d3.min(nodes, (d) => d.y) - 30 - padding;
    const maxY = d3.max(nodes, (d) => d.y) + 30 + padding;

    const graphWidth = maxX - minX;
    const graphHeight = maxY - minY;

    // 2. Calculate zoom scale
    const scale = Math.min(width / graphWidth, height / graphHeight);

    // Clamp it so it doesn't zoom out further than your limit (0.25) or in too close (4)
    const clampedScale = Math.max(0.25, Math.min(scale, 4));

    // 3. Find the center point
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    const translateX = width / 2 - midX * clampedScale;
    const translateY = height / 2 - midY * clampedScale;

    // 4. animate the camera to the new coordinates
    svg
      .transition()
      .duration(750) // 750ms animation
      .call(
        zoom.transform,
        d3.zoomIdentity.translate(translateX, translateY).scale(clampedScale),
      );
  });

  // Physics Dragging functionality
  function drag(simulation) {
    function dragstarted(event) {
      if (!event.active) simulation.alphaTarget(0.3).restart();
      event.subject.fx = event.subject.x;
      event.subject.fy = event.subject.y;
    }
    function dragged(event) {
      event.subject.fx = event.x;
      event.subject.fy = event.y;
    }
    function dragended(event) {
      if (!event.active) simulation.alphaTarget(0);
      event.subject.fx = null;
      event.subject.fy = null;
    }
    return d3
      .drag()
      .on("start", dragstarted)
      .on("drag", dragged)
      .on("end", dragended);
  }
}


// --- P5.js Canvas Setup for Interactive Header ---

// 1. Declare flock globally so both setup() and draw() can use it
let flock;

function setup() {
  const container = document.getElementById("p5-canvas-container");
  let canvas = createCanvas(container.clientWidth, container.clientHeight);
  canvas.parent("p5-canvas-container");

  flock = new Flock();

  // Add an initial set of boids into the system
  for (let i = 0; i < 50; i++) {
    let b = new Boid(width / 2, height / 2);
    flock.addBoid(b);
  }

}

function draw() {
  clear();

  flock.run();
}

// 3. Move p5 events outside of draw()
function mouseMoved() {
  flock.addBoid(new Boid(mouseX, mouseY));
}

// Automatically resize the canvas if the user resizes their browser window
function windowResized() {
  const container = document.getElementById("p5-canvas-container");
  if (container) {
    resizeCanvas(container.clientWidth, container.clientHeight);
  }
}


class Flock {
  constructor() {
    this.boids = [];
  }

  run() {
    for (let boid of this.boids) {
      boid.run(this.boids);
    }
  }

  addBoid(b) {
    this.boids.push(b);
    const MAX_BOIDS = 150; //max number of boids
    if (this.boids.length > MAX_BOIDS) {
      this.boids.shift(); // Kills the oldest boid if there are too many
    }
  }
}

class Boid {
  constructor(x, y) {
    this.acceleration = createVector(0, 0);
    this.velocity = createVector(random(-1, 1), random(-1, 1));
    this.position = createVector(x, y);
    this.size = 3.0;
    this.maxSpeed = 3;
    this.maxForce = 0.05;
    colorMode(HSB);
    let myColors = ["#f1f1f1", "#39FF14", "#041B15"];
    this.color = color(random(myColors));
  }

  run(boids) {
    this.flock(boids);
    this.update();
    this.borders();
    this.render();
  }

  applyForce(force) {
    this.acceleration.add(force);
  }

  flock(boids) {
    let separation = this.separate(boids);
    let alignment = this.align(boids);
    let cohesion = this.cohesion(boids);

    separation.mult(1.5);
    alignment.mult(1.0);
    cohesion.mult(1.0);

    this.applyForce(separation);
    this.applyForce(alignment);
    this.applyForce(cohesion);
  }

  update() {
    this.velocity.add(this.acceleration);
    this.velocity.limit(this.maxSpeed);
    this.position.add(this.velocity);
    this.acceleration.mult(0);
  }

  seek(target) {
    let desired = p5.Vector.sub(target, this.position);
    desired.normalize();
    desired.mult(this.maxSpeed);
    let steer = p5.Vector.sub(desired, this.velocity);
    steer.limit(this.maxForce);
    return steer;
  }

  render() {
    let theta = this.velocity.heading() + radians(90);
    fill(this.color);
    // stroke(255);
    noStroke();
    push();
    translate(this.position.x, this.position.y);
    rotate(theta);
    beginShape();
    vertex(0, -this.size * 2);
    vertex(-this.size, this.size * 2);
    vertex(this.size, this.size * 2);
    endShape(CLOSE);
    pop();
  }

  borders() {
    if (this.position.x < -this.size) this.position.x = width + this.size;
    if (this.position.y < -this.size) this.position.y = height + this.size;
    if (this.position.x > width + this.size) this.position.x = -this.size;
    if (this.position.y > height + this.size) this.position.y = -this.size;
  }

  separate(boids) {
    let desiredSeparation = 25.0;
    let steer = createVector(0, 0);
    let count = 0;
    for (let boid of boids) {
      let distanceToNeighbor = p5.Vector.dist(this.position, boid.position);
      if (distanceToNeighbor > 0 && distanceToNeighbor < desiredSeparation) {
        let diff = p5.Vector.sub(this.position, boid.position);
        diff.normalize();
        diff.div(distanceToNeighbor);
        steer.add(diff);
        count++;
      }
    }
    if (count > 0) steer.div(count);
    if (steer.mag() > 0) {
      steer.normalize();
      steer.mult(this.maxSpeed);
      steer.sub(this.velocity);
      steer.limit(this.maxForce);
    }
    return steer;
  }

  align(boids) {
    let neighborDistance = 50;
    let sum = createVector(0, 0);
    let count = 0;
    for (let i = 0; i < boids.length; i++) {
      let d = p5.Vector.dist(this.position, boids[i].position);
      if (d > 0 && d < neighborDistance) {
        sum.add(boids[i].velocity);
        count++;
      }
    }
    if (count > 0) {
      sum.div(count);
      sum.normalize();
      sum.mult(this.maxSpeed);
      let steer = p5.Vector.sub(sum, this.velocity);
      steer.limit(this.maxForce);
      return steer;
    } else {
      return createVector(0, 0);
    }
  }

  cohesion(boids) {
    let neighborDistance = 50;
    let sum = createVector(0, 0);
    let count = 0;
    for (let i = 0; i < boids.length; i++) {
      let d = p5.Vector.dist(this.position, boids[i].position);
      if (d > 0 && d < neighborDistance) {
        sum.add(boids[i].position);
        count++;
      }
    }
    if (count > 0) {
      sum.div(count);
      return this.seek(sum);
    } else {
      return createVector(0, 0);
    }
  }
}