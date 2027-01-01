"""Load synthetic input records at run creation and freeze them for review."""
from pathlib import Path
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from backend.app.config import get_settings

DATA = Path(__file__).with_name("data")
Label = Annotated[str, Field(min_length=1, max_length=96)]
SiteId = Annotated[str, Field(pattern=r"^WH-\d{2}$")]
Location = Annotated[str, Field(pattern=r"^[A-Z0-9]{1,8}-[A-Z0-9]{1,8}-[A-Z0-9]{1,8}$")]
Clock = Annotated[str, Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")]
Quantity = Annotated[int, Field(strict=True, ge=0, le=9_999_999)]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Requirement(Record):
    sku: Label
    owner: Label
    units: Annotated[int, Field(strict=True, ge=1, le=9999999)]


class StockValue(Record):
    sku: Label
    units: Quantity
    unit_cost: Quantity


class Site(Record):
    inventory: list[StockValue] = Field(default_factory=list, max_length=500)
    rate: dict | None = None
    proof: dict | None = None
    id: SiteId
    name: Label
    value: Annotated[int, Field(strict=True, ge=0, le=10**12)] | None = None
    capacity: Quantity
    position: tuple[Annotated[float, Field(ge=-90, le=90)], Annotated[float, Field(ge=-180, le=180)]]
    jurisdiction: Label | None = None
    storage_class: Label | None = None


class Item(Record):
    sku: Label
    item: Label
    units: Quantity
    unit_cost: Quantity
    invoice: Label
    owner: Label
    location: Location | None = None


class Movement(Record):
    ref: Label
    sku: Label
    units: Quantity
    kind: Literal["transfer", "dispatch"]
    time: Clock


class Confirmation(Movement):
    proof: Label


class Orders(Record):
    urgent: Quantity
    express: Quantity
    standard: Quantity


class Drill(Record):
    operator: Label
    fire_site: SiteId
    count_site: SiteId
    alarm: Clock
    alarm_zone: Annotated[str, Field(pattern=r"^[A-Z0-9]{1,8}$")] | None = None
    backlog_limit: Quantity
    max_replans: Annotated[int, Field(strict=True, ge=1, le=100)]
    commercial: dict | None = None
    basket: list[Requirement] = Field(default_factory=list, max_length=100)
    orders: Orders
    sites: list[Site] = Field(min_length=2, max_length=100)
    stock: list[Item] = Field(min_length=1, max_length=250)
    movements: list[Movement] = Field(max_length=500)
    confirmations: list[Confirmation] = Field(max_length=500)

    @property
    def demand(self) -> int:
        return sum(self.orders.model_dump().values())

    @property
    def backups(self) -> dict[str, int]:
        return {s.id: s.capacity for s in self.sites if s.id != self.fire_site and s.capacity}

    @property
    def ledger(self) -> int:
        return sum(item.units * item.unit_cost for item in self.stock)

    @property
    def owners(self) -> int:
        return len({item.owner for item in self.stock})

    @property
    def district(self) -> str:
        return next(s.name for s in self.sites if s.id == self.fire_site)

    @model_validator(mode="after")
    def consistent(self) -> Self:
        sites = {s.id for s in self.sites}
        if len(sites) != len(self.sites) or len({self.fire_site, self.count_site} & sites) != 2:
            raise ValueError("Use unique sites with separate fire and count locations.")
        for s in self.sites:
            if s.inventory:
                amount = sum(item.units * item.unit_cost for item in s.inventory)
                if (len({item.sku.casefold() for item in s.inventory}) != len(s.inventory)
                        or s.value not in (None, amount) or amount > 10**12):
                    raise ValueError("Conflicting inventory valuation.")
                s.value = amount
            if s.id == self.fire_site:
                if s.capacity or s.value is not None:
                    raise ValueError("The restricted site must have no capacity. Its ledger supplies the value.")
            elif s.value is None:
                raise ValueError("Supply each other site's book value.")
        if not self.demand or not self.backlog_limit or not self.backups:
            raise ValueError("Supply positive demand, a backlog threshold and at least one eligible backup.")
        locations = [item.location for item in self.stock if item.location]
        if len(set(locations)) != len(locations):
            raise ValueError("Use one stock line per storage bin.")
        skus = {item.sku for item in self.stock}
        if len(skus) != len(self.stock) or any(m.sku not in skus for m in self.movements):
            raise ValueError("Use unique stock SKUs and reference them in movements.")
        if self.ledger > 2**53 - 1 - sum(s.value or 0 for s in self.sites):
            raise ValueError("Ledger exceeds the exact integer range of the display.")
        return self

    def summary(self) -> dict:
        info = self.model_dump(exclude={"commercial", "sites", "stock", "movements", "confirmations"})
        info["opening_stock"] = [item.model_dump(exclude_none=True) for item in self.stock]
        sites = [dict(s.model_dump(mode="json", exclude_none=True), value=self.ledger if s.id == self.fire_site else s.value)
                 for s in self.sites]
        return {"sites": sites, "exercise": {**info, "demand": self.demand,
                                            "products": len(self.stock), "owners": self.owners}}


def load_drill(*, bundled: bool = False) -> Drill:
    override = "" if bundled else get_settings().warehouse_drill_file
    file = Path(override) if override else DATA / "drill.json"
    return Drill.model_validate_json(file.read_bytes())


def sample_csv() -> str:
    return (DATA / "inventory.csv").read_text(encoding="utf-8-sig")
