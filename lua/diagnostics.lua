-- What the simulator sees of an addon's code that the game never tells its author, for the page (the Addons panel's
-- Diagnose drawer, the inspector) and `addonsim check`:
--
--   globals     each global an addon's code created (the line that did), judged: a forgotten `local`, a name other
--               addons may share, or one it means to have (its saved variables, slash commands, its own namespace)
--   replaced    the game's globals an addon replaced: its function in place of the game's, or a value changed while its
--               files ran. In the game each taints the game's code that reads it
--   blocked     the protected actions refused (the taint log): a protected frame moved, shown or hidden by an addon's
--               code in combat (ADDON_ACTION_BLOCKED), a protected function called by one (ADDON_ACTION_FORBIDDEN),
--               each with the addon, the action, the code's path to it and how often
--   stand-ins   the functions the simulator only pretends to have that the addon's code reached, and where (sim.lua)
--   profile     its functions' own time, calls, worst call, memory made and what set them going (sim.lua's profiler)
--   explain     why a frame is not on the screen: hidden (where), a hidden parent, no alpha, no place, no size, off the
--               screen, clipped away, nothing to draw, covered
local sim = require("sim")

local diagnostics = {}

local getinfo = debug.getinfo

-- The addon a chunk name belongs to, not the game's own (Blizzard_...): nil for those and for the simulator's code
local function addonOfSource(source)
    local addon = source and source:match("^@Interface/AddOns/([^/]+)/")
    if addon and sim.isPlayersAddon(addon) then
        return addon
    end
    return nil
end

-- "Core.lua:12" in the addon's folder, from a chunk name and a line
local function whereIn(source, line)
    local path = source and source:match("^@Interface/AddOns/[^/]+/(.+)$")
    return path and (path .. ":" .. (line or 0)) or nil
end

local function findAddon(name)
    local addons = package.loaded["addons"]
    return addons and addons.byName and addons.byName[tostring(name):lower()] or nil
end

-- Globals --------------------------------------------------------------------------------------------------------

-- [addon] = { list = { { name, where, verdict, reason } }, byName = { [name] = entry } }
diagnostics.created = {}
-- [addon] = { list = { { name, where, type, note } }, byName = {} }
diagnostics.replaced = {}

local function judgeGlobal(addonName, name)
    if type(name) ~= "string" then
        return "shared", "a global keyed by a " .. type(name)
    end
    local addon = findAddon(addonName)
    if addon then
        for _, variable in ipairs(addon.savedVariables or {}) do
            if variable == name then
                return "fine", "a saved variable (its TOC's SavedVariables)"
            end
        end
        for _, variable in ipairs(addon.savedPerCharacter or {}) do
            if variable == name then
                return "fine", "a saved variable (its TOC's SavedVariablesPerCharacter)"
            end
        end
    end
    if name:match("^SLASH_") then
        return "fine", "a slash command's name (SLASH_...), which the game reads as a global"
    end
    if name:match("^BINDING_") then
        return "fine", "a key binding's label (BINDING_...), which the game reads as a global"
    end
    local lower, own = name:lower(), addonName:lower()
    local bare = own:gsub("[^%w]", "")
    if lower:sub(1, #own) == own or (#bare >= 3 and lower:gsub("[^%w]", ""):sub(1, #bare) == bare) then
        return "fine", "its own name: the addon's namespace"
    end
    if name == "_" then
        return "leak",
            "`_` made global: `local _` was meant. In the game it also taints the game's code, which uses `_` as well"
    end
    if name:match("^[a-z_]") or #name <= 2 then
        return "leak", "looks like a forgotten `local`: a short or lower-case name"
    end
    return "shared", "a global without the addon's name: another addon may use the same one"
end

local function addCreated(addon, name, where)
    local book = diagnostics.created[addon]
    if not book then
        book = { list = {}, byName = {} }
        diagnostics.created[addon] = book
    end
    if book.byName[name] then
        return
    end
    local verdict, reason = judgeGlobal(addon, name)
    local entry = { name = tostring(name), where = where, verdict = verdict, reason = reason }
    book.byName[name] = entry
    book.list[#book.list + 1] = entry
end

---A new global was set (the global table's __newindex, lua/api.lua): noted when an addon's own line set it
function diagnostics.noteGlobal(name)
    -- (1 this, 2 the metatable's __newindex, 3 the code that assigned)
    local info = getinfo(3, "Sl")
    local addon = info and addonOfSource(info.source)
    if addon then
        addCreated(addon, name, whereIn(info.source, info.currentline))
    end
end

local function addReplaced(addon, name, where, valueType, note)
    local book = diagnostics.replaced[addon]
    if not book then
        book = { list = {}, byName = {} }
        diagnostics.replaced[addon] = book
    end
    if book.byName[name] then
        return
    end
    local entry = { name = tostring(name), where = where, type = valueType, note = note }
    book.byName[name] = entry
    book.list[#book.list + 1] = entry
end

-- The game's globals before the first addon of the player's ran (functions replaced later are found by their
-- source), and before each addon's files ran (what changed while they ran)
local baseline, beforeFiles = nil, nil

local function copyGlobals()
    local copy = {}
    for key, value in next, sim.G do
        copy[key] = value
    end
    return copy
end

---An addon's files are about to run (lua/addons.lua): the game's globals noted, to see what they change
function diagnostics.startAddonFiles(addon)
    if not sim.isPlayersAddon(addon.name) then
        return
    end
    beforeFiles = copyGlobals()
    baseline = baseline or beforeFiles
end

---Its files ran: each global of the game it changed is noted (a value it set, or its function in place)
function diagnostics.finishAddonFiles(addon)
    if not beforeFiles then
        return
    end
    local before = beforeFiles
    beforeFiles = nil
    for key, value in next, sim.G do
        local old = before[key]
        if old ~= nil and not rawequal(old, value) then
            local where
            if type(value) == "function" then
                local info = getinfo(value, "S")
                where = info and whereIn(info.source, info.linedefined)
            end
            addReplaced(
                addon.name,
                key,
                where,
                type(old),
                type(old) == "function" and "the game's function replaced: hooksecurefunc keeps the game's code clean"
                    or "the game's value changed while its files ran"
            )
        end
    end
end

-- Functions of the game an addon replaced after its files ran (at login, in a handler): found by whose code the
-- function now there is
local function findLaterReplacements()
    if not baseline then
        return
    end
    for key, old in next, baseline do
        local value = rawget(sim.G, key)
        if type(old) == "function" and type(value) == "function" and not rawequal(old, value) then
            local info = getinfo(value, "S")
            local addon = info and addonOfSource(info.source)
            if addon then
                addReplaced(
                    addon,
                    key,
                    whereIn(info.source, info.linedefined),
                    "function",
                    "the game's function replaced: hooksecurefunc keeps the game's code clean"
                )
            end
        end
    end
end

-- The taint log ---------------------------------------------------------------------------------------------------

diagnostics.blocked = {} -- { kind, action, addon, count, time, inCombat, stack }
local blockedIndex = {}
local MAX_BLOCKED = 200

---A protected action refused: "blocked" (a protected frame's method in combat) or "forbidden" (a protected function)
function diagnostics.noteBlocked(kind, action)
    local addon = sim.getCallingAddon() or ""
    local stack = sim.addonStack(3)
    local key = kind .. "\0" .. action .. "\0" .. stack
    local entry = blockedIndex[key]
    if entry then
        entry.count, entry.time = entry.count + 1, sim.now
    else
        entry = {
            kind = kind,
            action = action,
            addon = addon,
            count = 1,
            time = sim.now,
            inCombat = sim.inCombat == true,
            stack = stack,
        }
        blockedIndex[key] = entry
        diagnostics.blocked[#diagnostics.blocked + 1] = entry
        if #diagnostics.blocked > MAX_BLOCKED then
            local dropped = table.remove(diagnostics.blocked, 1)
            blockedIndex[dropped.kind .. "\0" .. dropped.action .. "\0" .. dropped.stack] = nil
        end
    end
    sim.version = sim.version + 1
    return addon
end

-- The methods of a protected frame that the client refuses to an addon's code in combat (the frame is not moved,
-- shown or hidden, and ADDON_ACTION_BLOCKED fires: "Interface action failed because of an AddOn")
local PROTECTED_METHODS = {
    "Show",
    "Hide",
    "SetShown",
    "SetPoint",
    "SetAllPoints",
    "ClearAllPoints",
    "SetWidth",
    "SetHeight",
    "SetSize",
    "SetParent",
    "SetScale",
    "SetAttribute",
}

---Every frame type's protected methods guarded (once all the types are made: lua/boot.lua)
function diagnostics.installProtection()
    local W = require("widgets")
    local S = W.state
    local G = sim.G
    local guards = {}
    for _, definition in pairs(W.types) do
        if definition.chain.Frame then
            for _, name in ipairs(PROTECTED_METHODS) do
                local original = definition.methods[name]
                if original and not guards[original] then
                    guards[original] = function(self, ...)
                        if sim.inCombat then
                            local s = S[self]
                            if s and s.isProtected and not G.issecure() then
                                local action = require("scene").frameLabel(self) .. ":" .. name .. "()"
                                local addon = diagnostics.noteBlocked("blocked", action)
                                sim.fireEvent("ADDON_ACTION_BLOCKED", addon, action)
                                return
                            end
                        end
                        return original(self, ...)
                    end
                end
                if original then
                    definition.methods[name] = guards[original]
                end
            end
        end
    end
end

-- Why a frame is not on the screen ---------------------------------------------------------------------------------

---@return table? answer { isShowing, reasons = { { text, where? } }, notes = { { text, where? } } }
function diagnostics.explainFrame(object)
    local W = require("widgets")
    local S = W.state
    local scene = require("scene")
    local s = S[object]
    if not s then
        return nil
    end
    local label = scene.frameLabel
    local reasons, notes = {}, {}
    local function add(list, text, where)
        list[#list + 1] = { text = text, where = where }
    end

    -- Shown, and its parents
    if not s.shown then
        add(reasons, "It is hidden: Hide() was called on it, or it was made hidden", s.hiddenAt)
    else
        local node, depth = s.parent, 0
        while node and S[node] and depth < 60 do
            if not S[node].shown then
                add(reasons, "Its parent " .. label(node) .. " is hidden", S[node].hiddenAt)
                break
            end
            node, depth = S[node].parent, depth + 1
        end
    end

    -- Alpha: its own, or a parent's
    local alpha = object.GetEffectiveAlpha and object:GetEffectiveAlpha() or s.alpha or 1
    if alpha <= 0.002 then
        local node, depth, isFound = object, 0, false
        while node and S[node] and depth < 60 do
            if (S[node].alpha or 1) <= 0.002 then
                add(
                    reasons,
                    node == object and "Its alpha is 0 (SetAlpha)"
                        or ("Its parent " .. label(node) .. " has alpha 0 (SetAlpha)")
                )
                isFound = true
                break
            end
            if S[node].ignoreParentAlpha then
                break
            end
            node, depth = S[node].parent, depth + 1
        end
        if not isFound then
            add(reasons, "It is fully faded out (an alpha animation)")
        end
    end

    -- Its place and size
    local rect = W.computeRect(object)
    if not rect then
        if not s.points or #s.points == 0 then
            add(reasons, "It is not placed: it has no anchor points (SetPoint or SetAllPoints)")
        else
            local relatives = {}
            for _, anchor in ipairs(s.points) do
                local relative = anchor.relative
                if type(relative) == "table" and S[relative] and not W.computeRect(relative) then
                    relatives[#relatives + 1] = label(relative)
                end
            end
            add(
                reasons,
                #relatives > 0
                        and ("Its anchors give it no place: it hangs from " .. table.concat(relatives, ", ") .. ", which has none")
                    or "Its anchors give it no place (they do not settle a size: SetSize, or points on two sides)"
            )
        end
    else
        local width, height = rect[3] - rect[1], rect[4] - rect[2]
        if width <= 0.5 or height <= 0.5 then
            add(reasons, string.format("It has no size: %.0f×%.0f (SetSize, or anchors on two sides)", width, height))
        end
        local screenWidth, screenHeight = sim.screenWidth, sim.screenHeight
        if rect[3] <= 0 or rect[1] >= screenWidth or rect[4] <= 0 or rect[2] >= screenHeight then
            add(
                reasons,
                string.format(
                    "It is off the screen: its top left at %d,%d, the screen %d×%d",
                    math.floor(rect[1] + 0.5),
                    math.floor(screenHeight - rect[4] + 0.5),
                    screenWidth,
                    screenHeight
                )
            )
        elseif rect[1] < 0 or rect[2] < 0 or rect[3] > screenWidth or rect[4] > screenHeight then
            add(notes, "Part of it is off the screen")
        end
        local clip = scene.getClip and scene.getClip(object)
        if clip and (rect[3] <= clip[1] or rect[1] >= clip[3] or rect[4] <= clip[2] or rect[2] >= clip[4]) then
            add(reasons, "A parent that clips its children (SetClipsChildren, a scroll frame) cuts it away whole")
        end
    end
    local scale = object.GetEffectiveScale and object:GetEffectiveScale()
    if scale and scale < 0.05 then
        add(reasons, string.format("Its scale is %.3f: too small to see (SetScale)", scale))
    end

    -- What it draws
    if s.isFrame then
        local hasShownChild = false
        for _, child in ipairs(s.children or {}) do
            if S[child] and S[child].shown then
                hasShownChild = true
                break
            end
        end
        if scene.drawsSomething and not scene.drawsSomething(object) and not hasShownChild then
            add(notes, "It draws nothing itself: no texture or text of its own is shown, and no child is shown")
        end
    elseif s.type == "FontString" then
        if not s.text or s.text == "" then
            add(reasons, "It has no text (SetText)")
        end
    elseif s.type == "Texture" or s.type == "Line" then
        if not (s.texture or s.atlas or s.color or s.gradient) then
            add(reasons, "It has no texture, atlas or colour (SetTexture, SetAtlas, SetColorTexture)")
        end
    end

    -- Covered, when nothing else keeps it away: what is drawn over its centre, a child of its own left out
    if #reasons == 0 and rect and s.isFrame then
        local centreX, centreY = (rect[1] + rect[3]) / 2, (rect[2] + rect[4]) / 2
        local function isOwnChild(frame)
            local node, depth = frame and S[frame] and S[frame].parent, 0
            while node and depth < 60 do
                if node == object then
                    return true
                end
                node, depth = S[node] and S[node].parent, depth + 1
            end
            return false
        end
        for _, entry in ipairs(scene.inspect(centreX, sim.screenHeight - centreY, true)) do
            if entry.id == s.id then
                break
            end
            if not isOwnChild(W.byId[entry.id]) then
                add(
                    notes,
                    string.format(
                        "At its centre %s is drawn over it (%s, level %s)",
                        entry.name,
                        tostring(entry.strata),
                        tostring(entry.level)
                    )
                )
                break
            end
        end
    end
    return { isShowing = #reasons == 0, reasons = reasons, notes = notes }
end

---Frames by name (any case): exact first, then those starting with it, then the rest that hold it
function diagnostics.findFrames(text, limit)
    local W = require("widgets")
    local S = W.state
    local needle = tostring(text or ""):lower()
    if needle == "" then
        return {}
    end
    local ranked = {}
    for _, frame in ipairs(W.frames) do
        local s = S[frame]
        local name = s and s.name
        if name then
            local lower = name:lower()
            local at = lower:find(needle, 1, true)
            if at then
                ranked[#ranked + 1] =
                    { frame = frame, rank = lower == needle and 0 or (at == 1 and 1 or 2), name = name }
            end
        end
    end
    table.sort(ranked, function(first, second)
        if first.rank ~= second.rank then
            return first.rank < second.rank
        end
        return first.name < second.name
    end)
    local results = {}
    for index = 1, math.min(#ranked, limit or 30) do
        local frame = ranked[index].frame
        local s = S[frame]
        results[#results + 1] = {
            id = s.id,
            name = ranked[index].name,
            type = s.type,
            visible = W.isVisible(frame),
            creator = s.creator,
        }
    end
    return results
end

-- Reports ----------------------------------------------------------------------------------------------------------

local function round(value, places)
    local factor = 10 ^ (places or 3)
    return math.floor((value or 0) * factor + 0.5) / factor
end

local function getProfile(addonName)
    local profiler = sim.profiler
    local entry = profiler.byAddon[addonName]
    local seconds = math.max(sim.now - (profiler.since or 0), 0.001)
    local functions = {}
    for fn, stats in pairs(profiler.functions) do
        if stats.addon == addonName and stats.calls > 0 then
            local info = getinfo(fn, "S")
            local trigger, triggerMs, triggers = nil, -1, {}
            for name, ms in pairs(stats.contexts) do
                triggers[#triggers + 1] = { name = tostring(name), ms = round(ms) }
                if ms > triggerMs then
                    trigger, triggerMs = name, ms
                end
            end
            table.sort(triggers, function(first, second)
                return first.ms > second.ms
            end)
            functions[#functions + 1] = {
                where = info and whereIn(info.source, info.linedefined) or "?",
                calls = stats.calls,
                ms = round(stats.ms),
                average = round(stats.ms / stats.calls, 4),
                peak = round(stats.peak),
                kb = round(stats.kb, 1),
                trigger = trigger and tostring(trigger) or "other",
                triggers = { unpack(triggers, 1, math.min(#triggers, 6)) },
            }
        end
    end
    table.sort(functions, function(first, second)
        return first.ms > second.ms
    end)
    local ms, kb = entry and entry.ms or 0, entry and entry.kb or 0
    return {
        seconds = round(seconds, 1),
        ms = round(ms),
        kb = round(kb, 1),
        msPerSecond = round(ms / seconds),
        kbPerSecond = round(kb / seconds, 1),
        functions = { unpack(functions, 1, math.min(#functions, 40)) },
    }
end

local function getStubs(addonName)
    local list = {}
    for name, sites in pairs(sim.stubSites or {}) do
        local site = sites[addonName]
        if site then
            list[#list + 1] = { name = name, count = site.count, where = site.where }
        end
    end
    table.sort(list, function(first, second)
        return first.count > second.count
    end)
    return list
end

local function getBlocked(addonName)
    local list = {}
    for index = #diagnostics.blocked, 1, -1 do
        local entry = diagnostics.blocked[index]
        if addonName == nil or entry.addon == addonName then
            list[#list + 1] = entry
        end
    end
    return list
end

---One addon's findings: its globals, the game's it replaced, stand-ins reached, actions refused and its profile
function diagnostics.report(addonName)
    findLaterReplacements()
    local created = diagnostics.created[addonName]
    local replaced = diagnostics.replaced[addonName]
    return {
        addon = addonName,
        globals = created and created.list or {},
        replaced = replaced and replaced.list or {},
        stubs = getStubs(addonName),
        blocked = getBlocked(addonName),
        profile = getProfile(addonName),
    }
end

---Every addon of the player's that loaded, with the counts that need a look (for `addonsim check` and the page's list)
function diagnostics.summary()
    findLaterReplacements()
    local addons = require("addons")
    local rows = {}
    for _, addon in ipairs(addons.order or {}) do
        if sim.isPlayersAddon(addon.name) then
            local report = diagnostics.report(addon.name)
            local leaks, shared = 0, 0
            for _, entry in ipairs(report.globals) do
                if entry.verdict == "leak" then
                    leaks = leaks + 1
                elseif entry.verdict == "shared" then
                    shared = shared + 1
                end
            end
            rows[#rows + 1] = {
                addon = addon.name,
                leaks = leaks,
                shared = shared,
                replaced = #report.replaced,
                stubs = #report.stubs,
                blocked = #report.blocked,
                msPerSecond = report.profile.msPerSecond,
                kbPerSecond = report.profile.kbPerSecond,
            }
        end
    end
    return rows
end

---The taint log of every addon, newest first (the Errors panel)
function diagnostics.getBlockedLog()
    return getBlocked(nil)
end

return diagnostics
