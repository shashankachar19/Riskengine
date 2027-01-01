"""Single-shift order allocation. All currency inputs are integer AED."""
from collections import Counter
from typing import Literal
from pydantic import Field, model_validator

from .scenario import Record, Requirement, Label, Quantity, SiteId

Queue = Literal["urgent", "express", "standard"]


class Sale(Record):
    id: Label
    queue: Queue
    customer: Label
    items: list[Requirement] = Field(min_length=1, max_length=50)
    revenue: Quantity
    variable_cost: Quantity
    penalty: Quantity


class Rate(Record):
    transport: Quantity
    handling_per_unit: Quantity


class Book(Record):
    hours: int = Field(strict=True, ge=1, le=24)
    rates: dict[SiteId, Rate]
    orders: list[Sale] = Field(min_length=1, max_length=5000)

    @model_validator(mode="after")
    def unique(self):
        if len({o.id.casefold() for o in self.orders}) != len(self.orders):
            raise ValueError("Duplicate order ID.")
        if sum(len(o.items) for o in self.orders) > 20000:
            raise ValueError("Split the file into smaller shifts.")
        if not self.rates:
            raise ValueError("Missing rates.")
        max_transport = max(r.transport for r in self.rates.values())
        max_handling = max(r.handling_per_unit for r in self.rates.values())
        bound = sum(o.revenue + o.penalty + o.variable_cost + max_transport
                    + max_handling * sum(i.units for i in o.items) for o in self.orders)
        if bound > 2**53 - 1:
            raise ValueError("Financial values exceed exact display range.")
        return self

    def bind(self, drill):
        if self.rates.keys() != drill.backups.keys():
            raise ValueError("Supply rates for every backup site.")
        counts = Counter(o.queue for o in self.orders)
        drill.orders = type(drill.orders)(**{k: counts[k] for k in drill.orders.model_dump()})
        return self.model_dump()


def sample_book(drill):
    template = drill.commercial
    if not template:
        return None
    rows = []
    for queue, count in drill.orders.model_dump().items():
        for i in range(count):
            rows.append(dict(id=f"{queue}-{i+1:04d}", queue=queue, **template["profiles"][queue]))
    rates = {s.id: s.rate for s in drill.sites if s.id in drill.backups}
    return Book(hours=template["hours"], orders=rows, rates=rates).bind(drill)


def needs(row):
    items = Counter()
    for line in row["items"]:
        items[line["sku"], line["owner"]] += line["units"]
    return items


def ordered(rows, balanced):
    queues = {q: [] for q in ("urgent", "express", "standard")}
    for row in rows:
        queues[row["queue"]].append(row)
    yield from queues["urgent"]
    express, standard = queues["express"], queues["standard"]
    if not balanced:
        yield from express
        yield from standard
        return
    total = len(express) + len(standard)
    used = 0
    for i in range(total):
        if round((i + 1) * len(express) / total) > used:
            yield express[used]
            used += 1
        else:
            yield standard[i - used]


def assign(book, proofs, limits, delivered, policy):
    """Greedy whole-order placement. Evidence covers opening stock for this shift."""
    stock = {k: Counter() for k in limits}
    for site in limits:
        for lot in proofs.get(site, {}).get("lots", []):
            stock[site][lot["sku"], lot["owner"]] += lot["units"] - lot["held"] - lot["reserved"]
    pending = []
    for row in book["orders"]:
        if row["id"] in delivered:
            stock[delivered[row["id"]]].subtract(needs(row))
        else:
            pending.append(row)
    assigned = dict(delivered)
    capacity = Counter(delivered.values())
    for row in ordered(pending, policy == "balanced"):
        required = needs(row)
        options = [k for k in limits if capacity[k] < limits[k]
                   and all(stock[k][key] >= n for key, n in required.items())]
        if not options:
            continue
        site = min(options, key=lambda k: cost(book, k, row))
        stock[site].subtract(required)
        capacity[site] += 1
        assigned[row["id"]] = site
    return assigned


def cost(book, site, row):
    rate = book["rates"][site]
    return rate["transport"] + rate["handling_per_unit"] * sum(i["units"] for i in row["items"])


def totals(book, assignments):
    service = {"urgent": 0, "express": 0, "standard": 0}
    revenue = delayed = recovery = avoided = variable = 0
    for row in book["orders"]:
        site = assignments.get(row["id"])
        if not site:
            delayed += row["revenue"]
            continue
        service[row["queue"]] += 1
        revenue += row["revenue"]
        variable += row["variable_cost"]
        avoided += row["penalty"]
        recovery += cost(book, site, row)
    return dict(service=service, count=len(assignments), revenue=revenue, delayed=delayed,
                recovery=recovery, avoided=avoided, variable=variable,
                net=revenue-variable+avoided-recovery)
