--@addons SimDiagnose
-- What the diagnostics find in an addon's code (lua/diagnostics.lua, the Addons panel's Diagnose drawer, `addonsim
-- check`), on SimDiagnose's mistakes made on purpose: the globals it leaks (its saved variable, slash command and own
-- namespace left alone), the game's function it replaced, the stand-in it reached, the protected frame its code hid
-- in combat (refused, ADDON_ACTION_BLOCKED, the taint log), why its frames do not show, and its busy OnUpdate in the
-- profile.
local diagnostics = require("diagnostics")
local sim = require("sim")

local function findBy(list, key, value)
    for _, entry in ipairs(list) do
        if entry[key] == value then
            return entry
        end
    end
    return nil
end

-- Globals
local report = diagnostics.report("SimDiagnose")
local counter = findBy(report.globals, "name", "counter")
expect(
    counter and counter.verdict == "leak" and counter.where == "SimDiagnose.lua:7",
    "counter is a forgotten local, at SimDiagnose.lua:7"
)
local shared = findBy(report.globals, "name", "SharedOptions")
expect(shared and shared.verdict == "shared" and shared.where == "SimDiagnose.lua:8", "SharedOptions may be shared")
for _, name in ipairs({ "SimDiagnoseDB", "SLASH_SIMDIAGNOSE1", "SimDiagnose" }) do
    local entry = findBy(report.globals, "name", name)
    expect(entry and entry.verdict == "fine", name .. " is meant (" .. tostring(entry and entry.reason) .. ")")
end
local frameName = findBy(report.globals, "name", "SimDiagnoseHidden")
expect(frameName == nil, "a frame's name is the game's doing, not a global the addon leaked")

-- The game's function replaced
local replaced = findBy(report.replaced, "name", "GetLocale")
expect(
    replaced and replaced.type == "function" and replaced.where == "SimDiagnose.lua:11",
    "GetLocale replaced, its function at SimDiagnose.lua:11"
)

-- A stand-in reached, and where
G.SimDiagnose.CountPets()
report = diagnostics.report("SimDiagnose")
local stub = findBy(report.stubs, "name", "C_PetJournal.GetNumPets")
expect(stub and stub.where == "SimDiagnose.lua:34", "the stand-in reached at SimDiagnose.lua:34")

-- The protected frame hidden by its code in combat: refused, and logged
local heard = {}
local listener = G.CreateFrame("Frame")
listener:RegisterEvent("ADDON_ACTION_BLOCKED")
listener:SetScript("OnEvent", function(_, _, addon, action)
    heard[#heard + 1] = addon .. " " .. action
end)
expect(G.SimDiagnoseSecure:IsProtected(), "the secure button is protected")
G.SimDiagnose.HideSecure()
expect(not G.SimDiagnoseSecure:IsShown(), "out of combat its code may hide it")
G.SimDiagnoseSecure:Show()
sim.inCombat = true
G.SimDiagnose.HideSecure()
expect(G.SimDiagnoseSecure:IsShown(), "in combat the addon's Hide is refused: still shown")
expect(heard[1] == "SimDiagnose SimDiagnoseSecure:Hide()", "ADDON_ACTION_BLOCKED names the addon and the action")
report = diagnostics.report("SimDiagnose")
local blocked = report.blocked[1]
expect(
    blocked
        and blocked.kind == "blocked"
        and blocked.action == "SimDiagnoseSecure:Hide()"
        and blocked.inCombat
        and blocked.stack:find("SimDiagnose.lua:20", 1, true),
    "the taint log has it, with the line that hid it in its stack"
)
sim.inCombat = false

-- Why its frames do not show
local function explain(name)
    return diagnostics.explainFrame(G[name])
end
local hidden = explain("SimDiagnoseHidden")
expect(
    not hidden.isShowing and hidden.reasons[1].where == "SimDiagnose/SimDiagnose.lua:27",
    "hidden, by SimDiagnose.lua:27"
)
local unplaced = explain("SimDiagnoseUnplaced")
expect(not unplaced.isShowing and unplaced.reasons[1].text:find("no anchor points"), "never placed: no anchor points")
local child = G.CreateFrame("Frame", "SimDiagnoseChild", G.SimDiagnoseHidden)
child:SetAllPoints()
local childAnswer = explain("SimDiagnoseChild")
expect(childAnswer.reasons[1].text:find("SimDiagnoseHidden is hidden"), "a child: its parent is hidden")
local offscreen = G.CreateFrame("Frame", "SimDiagnoseAway", G.UIParent)
offscreen:SetSize(50, 50)
offscreen:SetPoint("TOPLEFT", G.UIParent, "TOPLEFT", -500, 0)
expect(explain("SimDiagnoseAway").reasons[1].text:find("off the screen"), "off the screen")
offscreen:SetPoint("TOPLEFT", G.UIParent, "TOPLEFT", 10, -10)
offscreen:SetAlpha(0)
expect(explain("SimDiagnoseAway").reasons[1].text:find("alpha is 0"), "alpha 0")
expect(explain("SimDiagnoseSecure").isShowing, "the secure button shows")

-- Frames found by name
local found = diagnostics.findFrames("simdiagnosehid")
expect(found[1] and found[1].name == "SimDiagnoseHidden" and found[1].visible == false, "found by name, any case")

-- The profile: its OnUpdate, its calls, the garbage it makes
sim.resetProfile()
wait(1)
report = diagnostics.report("SimDiagnose")
local busiest = report.profile.functions[1]
expect(
    busiest and busiest.trigger == "OnUpdate" and busiest.calls >= 10 and busiest.where == "SimDiagnose.lua:40",
    "its OnUpdate leads the profile ("
        .. tostring(busiest and busiest.where)
        .. ", "
        .. tostring(busiest and busiest.calls)
        .. " calls)"
)
expect(busiest and busiest.ms > 0, "its time is measured, not 0 (the clock runs: macOS's clock id is its own)")
expect(report.profile.kbPerSecond > 0, "the garbage it makes is counted (" .. report.profile.kbPerSecond .. " KB/s)")

-- The summary `addonsim check` prints
local row = findBy(diagnostics.summary(), "addon", "SimDiagnose")
expect(row and row.leaks == 1 and row.shared == 1 and row.replaced >= 1 and row.blocked == 1, "the summary's counts")
