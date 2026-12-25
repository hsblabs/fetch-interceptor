import { createFetchInterceptor } from "/library.js";

const maxEntries = 50;
const wire = document.querySelector(".wire");
const latency = wire.querySelector("input");
const reading = wire.querySelector("output");
const tap = document.querySelector(".tap input");
const log = document.querySelector("ol");
const stillness = matchMedia("(prefers-reduced-motion: reduce)");

const startTimes = new WeakMap();
const packets = new Set();

/* Observed traffic: everything below the wire comes from the library. */

const interceptor = createFetchInterceptor({
	matcher: (request) => {
		startTimes.set(request, performance.now());
		return true;
	},
	onIntercept: (request, response) =>
		record(request, response.status, () => [request, response]),
	onError: (request, error) => record(request, error.reason, () => [request]),
});

async function readMessage(message) {
	const text = await message.text();

	try {
		return JSON.stringify(JSON.parse(text), null, 2);
	} catch {
		return text;
	}
}

function element(tag, className, text) {
	const node = document.createElement(tag);
	node.className = className;
	node.textContent = text;
	return node;
}

function record(request, outcome, getMessages) {
	const duration = performance.now() - startTimes.get(request);
	const entry = element("li", typeof outcome === "number" ? "" : "broken", "");
	const details = document.createElement("details");
	const summary = document.createElement("summary");
	const messages = element("div", "messages", "");
	const time = element("span", "time", "");

	time.style.setProperty("--reach", Math.min(duration / latency.max, 1));
	summary.append(
		element("span", "", new URL(request.url).searchParams.get("client")),
		element("span", "outcome", outcome),
		time,
		element("span", "", `${Math.round(duration)} ms`),
	);
	details.append(summary, messages);
	entry.append(details);
	log.prepend(entry);

	while (log.childElementCount > maxEntries) {
		log.lastElementChild.remove();
	}

	if (!stillness.matches) {
		entry.animate(
			[{ height: 0, opacity: 0 }, { opacity: 0, offset: 0.4 }, {}],
			{ duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
		);
	}

	return Promise.all(getMessages().map(readMessage)).then((bodies) => {
		messages.append(...bodies.map((body) => element("pre", "", body)));
	});
}

/* Page traffic: ordinary fetch and XHR calls that know nothing of the library. */

const transports = {
	fetch(url, body, signal) {
		return fetch(url, { body, method: "POST", signal }).then((response) =>
			response.text(),
		);
	},
	XHR(url, body, signal) {
		return new Promise((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			xhr.open("POST", url);
			xhr.onload = resolve;
			xhr.onerror = xhr.onabort = reject;
			signal.addEventListener("abort", () => xhr.abort());
			xhr.send(body);
		});
	},
};

async function send(transport) {
	const delay = latency.valueAsNumber;
	const controller = new AbortController();
	const observed = tap.checked;
	const packet = element("button", observed ? "packet observed" : "packet", "");
	const distance = (wire.clientWidth - 44) * (delay / latency.max);

	packet.type = "button";
	packet.ariaLabel = `Abort ${transport}`;
	packet.onclick = () => controller.abort();
	packet.abort = packet.onclick;
	packets.add(packet);
	wire.append(packet);

	const flight = packet.animate(
		stillness.matches
			? [{ opacity: 0.4 }, { opacity: 1 }]
			: [
					{ transform: "none" },
					{ transform: `translateX(${distance}px)` },
					{ transform: "none" },
				],
		{ duration: Math.max(delay, 120), fill: "forwards" },
	);

	try {
		await transports[transport](
			`/api/demo?client=${transport}&delayMs=${delay}`,
			JSON.stringify({ sent: new Date().toISOString() }),
			controller.signal,
		);
	} catch {
		packet.classList.add("broken");
	}

	packets.delete(packet);
	packet.disabled = true;
	flight.pause();

	if (!stillness.matches) {
		const position = getComputedStyle(packet).transform;
		const isBroken = packet.classList.contains("broken");
		// An observed result runs down the tap; anything else ends where it is.
		const end = isBroken ? "scale(2.4)" : observed ? "translateY(92px)" : "";
		const from = position === "none" ? "" : position;

		await packet.animate(
			[
				{ opacity: 1, transform: from || "none" },
				{ opacity: 0, transform: `${from} ${end}`.trim() || "none" },
			],
			{ duration: 260, easing: "ease-in" },
		).finished;
	}

	packet.remove();
}

/* Controls */

function showLatency() {
	wire.style.setProperty("--reach", latency.value / latency.max);
	reading.value = `${latency.value} ms`;
}

function applyTap() {
	if (tap.checked) {
		interceptor.start();
	} else {
		interceptor.stop();
	}
}

for (const button of document.querySelectorAll("[data-transport]")) {
	button.onclick = () => send(button.dataset.transport);
}

latency.oninput = showLatency;
tap.onchange = applyTap;
addEventListener("keydown", (event) => {
	if (event.key === "Escape") {
		for (const packet of packets) packet.abort();
	}
});

showLatency();
applyTap();
